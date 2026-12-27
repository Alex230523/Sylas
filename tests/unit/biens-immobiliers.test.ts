import { describe, expect, it } from "vitest";
import {
  addressLine,
  annualCents,
  chargeActive,
  formatYield,
  leaseState,
  portfolio,
  propertyRemarks,
  shareOf,
  yearFigures,
  type ChargeLine,
  type LeaseLine,
  type PropertyFacts,
} from "@/domains/finances/property-format";
import { getAction } from "@/actions/registry";
import { ledgerTotals, missingRents, monthName, ofMonth, shiftMonth, type RentLease } from "@/domains/finances/property-ledger-format";
import { issueAgeDays, issueAmount, issueTotals, type IssueMoney } from "@/domains/finances/property-issue-format";
import {
  cashFigures,
  equityCents,
  loanSummary,
  monthlyPaymentCents,
  monthlyRate,
  outstandingCents,
  paymentsMade,
  simulate,
  type LoanTerms,
} from "@/domains/finances/property-loan";
import { propertyInputSchema, propertyPatchSchema } from "@/domains/finances/properties";

/** Biens immobiliers (ADR 0068) : les calculs purs. Montants et adresses fictifs. */
const today = "2027-03-15";

const owned: PropertyFacts = {
  role: "owner",
  stage: "actif",
  usedByMe: false,
  priceCents: 200_000_00,
  feesCents: 25_000_00,
  valueCents: null,
  expectedRentCents: null,
  sharePct: 100,
};

const lease = (over: Partial<LeaseLine> = {}): LeaseLine => ({
  startsOn: "2026-01-01",
  endsOn: null,
  endedOn: null,
  rentCents: 900_00,
  chargesCents: 50_00,
  ...over,
});

const charge = (over: Partial<ChargeLine> = {}): ChargeLine => ({
  amountCents: 600_00,
  period: "an",
  category: "assurance",
  recoverable: false,
  startsOn: null,
  endsOn: null,
  ...over,
});

describe("état d'un bail", () => {
  it("est à venir, en cours ou terminé selon ses dates", () => {
    expect(leaseState(lease({ startsOn: "2027-04-01" }), today)).toBe("upcoming");
    expect(leaseState(lease(), today)).toBe("running");
    expect(leaseState(lease({ endedOn: "2027-03-14" }), today)).toBe("ended");
  });

  it("court encore le jour du départ, et après un terme dépassé sans départ noté", () => {
    expect(leaseState(lease({ endedOn: today }), today)).toBe("running");
    expect(leaseState(lease({ endsOn: "2026-12-31" }), today)).toBe("running");
  });
});

describe("charges", () => {
  it("ramène un montant à l'année selon son rythme", () => {
    expect(annualCents({ amountCents: 100_00, period: "mois" })).toBe(1_200_00);
    expect(annualCents({ amountCents: 100_00, period: "trimestre" })).toBe(400_00);
    expect(annualCents({ amountCents: 100_00, period: "an" })).toBe(100_00);
  });

  it("n'est active qu'entre ses dates, bornes comprises", () => {
    expect(chargeActive({ startsOn: null, endsOn: null }, today)).toBe(true);
    expect(chargeActive({ startsOn: today, endsOn: today }, today)).toBe(true);
    expect(chargeActive({ startsOn: "2027-03-16", endsOn: null }, today)).toBe(false);
    expect(chargeActive({ startsOn: null, endsOn: "2027-03-14" }, today)).toBe(false);
  });
});

describe("une année d'un bien possédé", () => {
  it("compte les loyers des baux en cours, retire les charges à sa charge, calcule le rendement sur prix et frais", () => {
    const figures = yearFigures(
      owned,
      [lease(), lease({ endedOn: "2026-06-30", rentCents: 800_00 })],
      [
        charge(),
        charge({ amountCents: 100_00, period: "mois", category: "copropriete", recoverable: true }),
        charge({ endsOn: "2026-12-31" }),
      ],
      today,
    );
    expect(figures).toMatchObject({
      rentCents: 10_800_00,
      rentEstimated: false,
      chargesCents: 600_00,
      recoverableCents: 1_200_00,
      leaseChargesCents: 600_00,
      netCents: 10_200_00,
      investedCents: 225_000_00,
      grossYieldPct: 4.8,
      netYieldPct: 4.5,
      runningLeases: 1,
    });
  });

  it("ne donne pas de rendement sans prix", () => {
    const figures = yearFigures({ ...owned, priceCents: null, feesCents: null }, [lease()], [], today);
    expect(figures.investedCents).toBeNull();
    expect(figures.grossYieldPct).toBeNull();
    expect(figures.netYieldPct).toBeNull();
  });

  it("sans bail, prend le loyer attendu et le dit estimé", () => {
    const figures = yearFigures({ ...owned, stage: "projet", expectedRentCents: 1_000_00 }, [], [charge()], today);
    expect(figures).toMatchObject({ rentCents: 12_000_00, rentEstimated: true, netCents: 11_400_00, runningLeases: 0 });
    expect(figures.grossYieldPct).toBe(5.3);
  });

  it("un logement utilisé par Alex n'a ni loyer attendu ni rendement", () => {
    const figures = yearFigures({ ...owned, usedByMe: true, expectedRentCents: 1_000_00 }, [], [charge()], today);
    expect(figures).toMatchObject({ rentCents: 0, rentEstimated: false, chargesCents: 600_00, netCents: -600_00 });
    expect(figures.grossYieldPct).toBeNull();
    expect(figures.netYieldPct).toBeNull();
  });
});

describe("une année d'un bien loué par Alex", () => {
  it("additionne loyer, charges du bail et charges propres, sans rendement", () => {
    const figures = yearFigures(
      { ...owned, role: "tenant", priceCents: null, feesCents: null },
      [lease()],
      [charge({ category: "energie" })],
      today,
    );
    expect(figures).toMatchObject({ rentCents: 10_800_00, leaseChargesCents: 600_00, chargesCents: 600_00, netCents: -12_000_00 });
    expect(figures.netYieldPct).toBeNull();
  });
});

describe("remarques", () => {
  it("signale un logement vide, un terme proche, un terme dépassé", () => {
    expect(propertyRemarks(owned, [], today).map((r) => r.text)).toEqual(["Aucun bail en cours : le logement est vide."]);
    expect(propertyRemarks(owned, [lease({ endsOn: "2027-06-30" })], today)[0]!.text).toContain("arrive à son terme le 30 juin 2027");
    expect(propertyRemarks(owned, [lease({ endsOn: "2027-01-31" })], today)[0]!.text).toContain("prolongé ou terminé");
    expect(propertyRemarks(owned, [lease({ endsOn: "2028-06-30" })], today)).toEqual([]);
  });

  it("annonce le prochain bail d'un logement vide", () => {
    expect(propertyRemarks(owned, [lease({ startsOn: "2027-05-01" })], today)[0]!.text).toBe(
      "Aucun bail en cours : le prochain commence le 1 mai 2027.",
    );
  });

  it("ne dit rien d'un projet, d'un ancien bien, d'un logement utilisé", () => {
    expect(propertyRemarks({ ...owned, stage: "projet" }, [], today)).toEqual([]);
    expect(propertyRemarks({ ...owned, stage: "ancien" }, [], today)).toEqual([]);
    expect(propertyRemarks({ ...owned, usedByMe: true }, [], today)).toEqual([]);
  });
});

describe("total des biens", () => {
  it("ne compte que les biens en cours, à la part d'Alex ; un loyer attendu n'est pas un loyer reçu", () => {
    const half = { ...owned, sharePct: 50, valueCents: 260_000_00 };
    const empty = { ...owned, expectedRentCents: 700_00 };
    const project = { ...owned, stage: "projet" as const, expectedRentCents: 1_000_00 };
    const rented = { ...owned, role: "tenant" as const, priceCents: null, feesCents: null };
    const totals = portfolio([
      { property: half, figures: yearFigures(half, [lease()], [charge()], today) },
      { property: empty, figures: yearFigures(empty, [], [charge()], today) },
      { property: project, figures: yearFigures(project, [], [], today) },
      { property: rented, figures: yearFigures(rented, [lease({ rentCents: 700_00, chargesCents: 0 })], [], today) },
    ]);
    expect(totals).toEqual({
      owned: 2,
      rented: 1,
      projects: 1,
      rentCents: 5_400_00,
      chargesCents: 300_00 + 600_00,
      netCents: 5_100_00 - 600_00,
      valueCents: 130_000_00 + 200_000_00,
      tenantCostCents: 8_400_00,
    });
  });

  it("arrondit une part au centime", () => {
    expect(shareOf(1001, 33.33)).toBe(334);
  });
});

describe("affichage", () => {
  it("écrit un rendement et une adresse avec ce qui est connu", () => {
    expect(formatYield(4.5)).toBe("4,5 %");
    expect(formatYield(null)).toBe("—");
    expect(addressLine({ street: "Rue de l'Exemple 1", postalCode: "1000", city: "Bruxelles", country: "BE" })).toBe(
      "Rue de l'Exemple 1, 1000 Bruxelles",
    );
    expect(addressLine({ street: null, postalCode: null, city: "Lille", country: "FR" })).toBe("Lille, FR");
    expect(addressLine({ street: null, postalCode: null, city: null, country: "BE" })).toBeNull();
  });
});

describe("schémas", () => {
  it("un bien nouveau est un projet, en Belgique, à 100 %", () => {
    expect(propertyInputSchema.parse({ name: " Studio fictif " })).toMatchObject({
      name: "Studio fictif",
      stage: "projet",
      role: "owner",
      usedByMe: false,
      country: "BE",
      sharePct: 100,
    });
    expect(propertyInputSchema.parse({ name: "Gîte fictif", country: "fr" }).country).toBe("FR");
  });

  it("une modification ne remet aucun champ absent à sa valeur par défaut", () => {
    expect(propertyPatchSchema.parse({ usedByMe: true })).toEqual({ usedByMe: true });
    expect(() => propertyPatchSchema.parse({})).toThrow();
  });
});

describe("actions", () => {
  it("une IA prépare une fiche, un bail ou une charge sur validation, et ne retire jamais un bien", () => {
    const policy = (name: Parameters<typeof getAction>[0]) => getAction(name).agents;
    expect(policy("finances.property.create")).toBe("validation");
    expect(policy("finances.lease.update")).toBe("validation");
    expect(policy("finances.property_charge.remove")).toBe("validation");
    expect(policy("finances.property.remove")).toBe("forbidden");
  });
});

describe("prêt (ADR 0069)", () => {
  const loan: LoanTerms = { principalCents: 250_000_00, ratePct: 3.5, months: 300, firstPaymentOn: "2027-01-05" };

  it("ramène le taux annuel au mois par la racine douzième, comme les grilles des banques", () => {
    expect((monthlyRate(4.87) * 100).toFixed(6)).toBe("0.397047");
    expect(monthlyRate(0)).toBe(0);
  });

  it("calcule une mensualité constante ; sans intérêt, le capital divisé par la durée", () => {
    expect(monthlyPaymentCents(250_000_00, 3.5, 300)).toBe(1_244_21);
    expect(monthlyPaymentCents(120_000_00, 0, 240)).toBe(500_00);
    expect(monthlyPaymentCents(0, 3, 240)).toBe(0);
  });

  it("compte les mensualités échues à la date, jamais plus que la durée", () => {
    expect(paymentsMade(loan, "2027-01-04")).toBe(0);
    expect(paymentsMade(loan, "2027-01-05")).toBe(1);
    expect(paymentsMade(loan, "2027-03-04")).toBe(2);
    expect(paymentsMade(loan, "2027-03-15")).toBe(3);
    expect(paymentsMade(loan, "2060-01-01")).toBe(300);
    expect(paymentsMade({ ...loan, firstPaymentOn: null }, today)).toBe(0);
  });

  it("donne le capital restant dû : tout au départ, rien à la fin", () => {
    expect(outstandingCents({ ...loan, firstPaymentOn: null }, today)).toBe(250_000_00);
    expect(outstandingCents(loan, "2037-01-04")).toBe(174_701_95);
    expect(outstandingCents(loan, "2052-01-05")).toBe(0);
    expect(outstandingCents({ principalCents: 120_000_00, ratePct: 0, months: 240, firstPaymentOn: "2027-01-01" }, "2027-12-31")).toBe(
      114_000_00,
    );
  });

  it("résume un prêt : intérêts sur toute la durée, mois de la dernière mensualité", () => {
    expect(loanSummary(loan, today)).toEqual({
      paymentCents: 1_244_21,
      interestCents: 123_262_17,
      outstandingCents: outstandingCents(loan, today),
      paymentsMade: 3,
      paymentsLeft: 297,
      lastMonth: "2051-12",
    });
    expect(loanSummary({ ...loan, firstPaymentOn: null }, today).lastMonth).toBeNull();
  });

  it("compte le prêt dans l'année d'un bien : mensualité, reste par mois, apport, rendement sur l'apport", () => {
    const figures = yearFigures(owned, [lease()], [charge()], today);
    const cash = cashFigures(owned, figures, [{ principalCents: 180_000_00, ratePct: 3.5, months: 300, firstPaymentOn: null }], today);
    const payment = monthlyPaymentCents(180_000_00, 3.5, 300);
    expect(cash).toEqual({
      paymentCents: payment,
      monthlyLeftCents: Math.round((10_200_00 - payment * 12) / 12),
      ownFundsCents: 45_000_00,
      cashYieldPct: Math.round(((10_200_00 - payment * 12) / 45_000_00) * 1000) / 10,
      outstandingCents: 180_000_00,
      borrowedCents: 180_000_00,
    });
    // Un prêt fini ne pèse plus ; sans prix, pas d'apport ; un logement utilisé n'a pas de rendement.
    expect(cashFigures(owned, figures, [{ ...loan, firstPaymentOn: "1990-01-01" }], today).paymentCents).toBe(0);
    expect(cashFigures(owned, { ...figures, investedCents: null }, [], today).ownFundsCents).toBeNull();
    const lived = { ...owned, usedByMe: true };
    expect(cashFigures(lived, yearFigures(lived, [], [charge()], today), [loan], today).cashYieldPct).toBeNull();
  });

  it("simule un achat sans rien lire : emprunt, mensualité, reste, rendements", () => {
    const result = simulate({
      priceCents: 200_000_00,
      feesCents: 25_000_00,
      ownFundsCents: 45_000_00,
      ratePct: 3.5,
      months: 300,
      rentCents: 900_00,
      chargesYearCents: 600_00,
    });
    const payment = monthlyPaymentCents(180_000_00, 3.5, 300);
    expect(result).toMatchObject({ borrowedCents: 180_000_00, paymentCents: payment, grossYieldPct: 4.8, netYieldPct: 4.5 });
    expect(result.monthlyLeftCents).toBe(Math.round((10_200_00 - payment * 12) / 12));
    // Un apport qui couvre tout : rien à emprunter, pas de mensualité.
    expect(
      simulate({
        priceCents: 100_000_00,
        feesCents: 0,
        ownFundsCents: 150_000_00,
        ratePct: 3,
        months: 240,
        rentCents: 0,
        chargesYearCents: 0,
      }),
    ).toMatchObject({
      borrowedCents: 0,
      paymentCents: 0,
      interestCents: 0,
    });
  });

  it("donne la valeur nette d'un bien : valeur (sinon prix) moins capital restant dû, à la part d'Alex", () => {
    const due = outstandingCents(loan, today);
    expect(equityCents({ valueCents: 300_000_00, priceCents: 250_000_00, sharePct: 100 }, [loan], today)).toBe(300_000_00 - due);
    expect(equityCents({ valueCents: null, priceCents: 250_000_00, sharePct: 50 }, [loan], today)).toBe(Math.round((250_000_00 - due) / 2));
  });
});

describe("problèmes et travaux (ADR 0070)", () => {
  const issue = (over: Partial<IssueMoney> = {}): IssueMoney => ({
    status: "ouvert",
    openedOn: "2027-02-01",
    resolvedOn: null,
    quoteCents: null,
    costCents: null,
    payer: null,
    ...over,
  });

  it("retient le coût final, sinon le devis", () => {
    expect(issueAmount(issue({ quoteCents: 400_00, costCents: 450_00 }))).toEqual({ cents: 450_00, estimated: false });
    expect(issueAmount(issue({ quoteCents: 400_00 }))).toEqual({ cents: 400_00, estimated: true });
    expect(issueAmount(issue())).toBeNull();
  });

  it("totalise une année : à ma charge, devis en attente, payé par d'autres", () => {
    const totals = issueTotals(
      [
        issue({ status: "regle", resolvedOn: "2027-02-10", costCents: 450_00, payer: "moi" }),
        issue({ quoteCents: 1_200_00 }),
        issue({ status: "en_cours", costCents: 300_00, payer: "assurance" }),
        issue({ status: "regle", resolvedOn: "2027-03-01", costCents: 80_00, payer: "partage" }),
        // Ouvert l'an dernier, réglé cette année : compte cette année.
        issue({ status: "regle", openedOn: "2026-12-20", resolvedOn: "2027-01-05", costCents: 100_00, payer: "locataire" }),
        // Réglé l'an dernier : ne compte plus.
        issue({ status: "regle", openedOn: "2026-05-01", resolvedOn: "2026-05-20", costCents: 999_00, payer: "moi" }),
        issue({ openedOn: "2026-11-01" }),
      ],
      "2027",
    );
    expect(totals).toEqual({ open: 3, mineCents: 530_00, mineQuotedCents: 1_200_00, othersCents: 400_00 });
  });

  it("compte les jours depuis l'ouverture", () => {
    expect(issueAgeDays(issue(), "2027-02-01")).toBe(0);
    expect(issueAgeDays(issue(), "2027-03-15")).toBe(42);
  });

  it("une IA note ou met à jour un problème sur validation, et ne le retire pas", () => {
    expect(getAction("finances.property_issue.create").agents).toBe("validation");
    expect(getAction("finances.property_issue.update").agents).toBe("validation");
    expect(getAction("finances.property_issue.remove").agents).toBe("forbidden");
  });
});

describe("montants réels (ADR 0071)", () => {
  const rent = (over: Partial<RentLease> = {}): RentLease => ({
    startsOn: "2026-01-01",
    endsOn: null,
    endedOn: null,
    rentCents: 900_00,
    chargesCents: 50_00,
    paymentDay: 5,
    ...over,
  });

  it("totalise le reçu et le payé d'une période, bornes comprises", () => {
    const movements = [
      { date: "2027-01-01", amountCents: 950_00 },
      { date: "2027-02-05", amountCents: 950_00 },
      { date: "2027-02-20", amountCents: -180_50 },
      { date: "2027-03-15", amountCents: -40_00 },
      { date: "2026-12-31", amountCents: 950_00 },
      { date: "2027-03-16", amountCents: 950_00 },
    ];
    expect(ledgerTotals(movements, "2027-01-01", "2027-03-15")).toEqual({
      receivedCents: 1_900_00,
      paidCents: 220_50,
      netCents: 1_679_50,
      count: 4,
    });
    expect(ledgerTotals([], "2027-01-01", "2027-03-15")).toEqual({ receivedCents: 0, paidCents: 0, netCents: 0, count: 0 });
  });

  it("décale un mois à travers les années", () => {
    expect(shiftMonth("2027-03", -3)).toBe("2026-12");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(monthName("2026-12")).toBe("décembre 2026");
    expect(ofMonth("2026-10")).toBe("d'octobre 2026");
    expect(ofMonth("2027-03")).toBe("de mars 2027");
    expect(ofMonth("2027-08")).toBe("d'août 2027");
  });

  it("signale un loyer qui ne se voit pas, passé le délai de grâce", () => {
    // Le 15 mars : janvier et février sont payés, mars (dû le 5, grâce jusqu'au 10) manque.
    const paid = [
      { date: "2027-01-06", amountCents: 950_00 },
      { date: "2027-02-04", amountCents: 950_00 },
    ];
    expect(missingRents([rent()], paid, today)).toEqual([
      { month: "2027-03", dueOn: "2027-03-05", expectedCents: 900_00, receivedCents: 0 },
    ]);
    // Reçu en partie : toujours signalé, avec ce qui a été vu.
    expect(missingRents([rent()], [...paid, { date: "2027-03-08", amountCents: 500_00 }], today)).toEqual([
      { month: "2027-03", dueOn: "2027-03-05", expectedCents: 900_00, receivedCents: 500_00 },
    ]);
    expect(missingRents([rent()], [...paid, { date: "2027-03-08", amountCents: 950_00 }], today)).toEqual([]);
  });

  it("attend la fin du délai de grâce, et ne demande rien avant le début ni après le départ", () => {
    const paid = [
      { date: "2027-01-06", amountCents: 950_00 },
      { date: "2027-02-04", amountCents: 950_00 },
    ];
    // Dû le 12, grâce jusqu'au 17 : le 15, rien à dire pour mars.
    expect(missingRents([rent({ paymentDay: 12 })], paid, today)).toEqual([]);
    // Bail commencé le 1er mars, payable le 5 : seul mars est attendu.
    expect(missingRents([rent({ startsOn: "2027-03-01" })], [], today).map((m) => m.month)).toEqual(["2027-03"]);
    // Parti fin janvier : février et mars ne sont pas dus.
    expect(missingRents([rent({ endedOn: "2027-01-31" })], [], today).map((m) => m.month)).toEqual(["2027-01"]);
    // Sans jour de paiement : le 1er. Un jour 31 en février : le dernier jour du mois.
    expect(missingRents([rent({ paymentDay: null })], [], today)[0]).toMatchObject({ month: "2027-01", dueOn: "2027-01-01" });
    expect(missingRents([rent({ paymentDay: 31 })], [], today).map((m) => m.dueOn)).toEqual(["2027-01-31", "2027-02-28"]);
  });

  it("additionne les loyers de plusieurs baux du même bien ; une sortie ne paie pas un loyer", () => {
    const leases = [rent(), rent({ rentCents: 400_00, paymentDay: 1 })];
    const movements = [
      { date: "2027-03-02", amountCents: 400_00 },
      { date: "2027-03-06", amountCents: -2_000_00 },
    ];
    expect(missingRents(leases, movements, today, 5, 1)).toEqual([
      { month: "2027-03", dueOn: "2027-03-05", expectedCents: 1_300_00, receivedCents: 400_00 },
    ]);
  });
});
