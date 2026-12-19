import { describe, expect, it } from "vitest";
import { seasonOf } from "@/domains/business/club";
import {
  fundingFigures,
  inSeason,
  installmentStates,
  seasonFunding,
  seniority,
  spansSeasons,
  type FundingLine,
} from "@/domains/business/club-ledger";

/** Plan unique 32 : finances du club, sans base. Données fictives. */

const s2026 = seasonOf("2026-12-19"); // 2026-09-01 → 2027-08-31
const s2025 = seasonOf("2026-03-01"); // 2025-09-01 → 2026-08-31
const line = (over: Partial<FundingLine>): FundingLine => ({
  id: "f",
  kind: "subsidy",
  stage: "granted",
  amountEur: 6000,
  perYear: false,
  since: null,
  endsOn: null,
  ...over,
});

describe("saisons", () => {
  it("un sponsor annuel de mars à février est à cheval sur deux saisons, compté dans chacune", () => {
    const sponsor = line({ kind: "sponsor", amountEur: 5000, perYear: true, since: "2026-03-01", endsOn: "2027-02-28" });
    expect(inSeason(sponsor, s2025)).toBe(true);
    expect(inSeason(sponsor, s2026)).toBe(true);
    expect(spansSeasons(sponsor, s2026)).toBe(true);
    const lines = [{ line: sponsor, figures: fundingFigures(sponsor, [], [], s2026) }];
    expect(seasonFunding(lines, "sponsor", s2026).grantedEur).toBe(5000);
    expect(seasonFunding(lines, "sponsor", s2025).grantedEur).toBe(5000);
    expect(inSeason(sponsor, seasonOf("2027-10-01"))).toBe(false);
  });

  it("sans dates, un financement vaut pour la saison ; dans la saison, il n'est pas « à cheval »", () => {
    expect(inSeason(line({}), s2026)).toBe(true);
    expect(spansSeasons(line({ since: "2026-09-15", endsOn: "2027-06-30" }), s2026)).toBe(false);
  });

  it("ancienneté en saisons commencées", () => {
    expect(seniority("2023-10-01", s2026)).toBe("4e saison");
    expect(seniority("2026-09-01", s2026)).toBe("1re saison");
    expect(seniority("2027-01-10", s2026)).toBe("1re saison");
    expect(seniority(null, s2026)).toBeNull();
  });
});

describe("promis, accordé, encaissé", () => {
  it("un subside en deux tranches : la première reçue, la seconde attendue, le reste dû", () => {
    const tranches = [
      { id: "b", dueOn: "2027-02-15", amountEur: 3000 },
      { id: "a", dueOn: "2026-10-15", amountEur: 3000 },
    ];
    const receipts = [{ transactionItemId: "t1", bookedOn: "2026-10-20", amountEur: 3000 }];
    const fig = fundingFigures(line({}), tranches, receipts, s2026);
    expect(fig.installments.map((i) => [i.id, i.received])).toEqual([
      ["a", true],
      ["b", false],
    ]);
    expect(fig.nextInstallment).toMatchObject({ id: "b" });
    expect(fig).toMatchObject({ grantedEur: 6000, promisedEur: null, receivedEur: 3000, receivedInSeasonEur: 3000, leftEur: 3000 });
    // Un centime de frais bancaires ne laisse pas la tranche ouverte.
    expect(installmentStates(tranches, [{ transactionItemId: "t", bookedOn: "2026-10-20", amountEur: 2999.99 }])[0]!.received).toBe(true);
  });

  it("une promesse sans montant : ni accordé ni reste, et le total la signale", () => {
    const promise = line({ kind: "sponsor", stage: "promised", amountEur: null });
    const fig = fundingFigures(promise, [], [], s2026);
    expect(fig).toMatchObject({ promisedEur: null, grantedEur: null, leftEur: null, receivedEur: 0 });
    const totals = seasonFunding([{ line: promise, figures: fig }], "sponsor", s2026);
    expect(totals).toMatchObject({ grantedEur: 0, promisedEur: 0, promisedWithoutAmount: 1, count: 1 });
  });

  it("un versement de la saison passée ne compte pas dans la saison en cours", () => {
    const receipts = [
      { transactionItemId: "old", bookedOn: "2026-08-31", amountEur: 1000 },
      { transactionItemId: "new", bookedOn: "2026-09-01", amountEur: 500 },
    ];
    expect(fundingFigures(line({}), [], receipts, s2026)).toMatchObject({ receivedEur: 1500, receivedInSeasonEur: 500 });
  });
});
