import type { PropertyFacts, YearFigures } from "./property-format";

/**
 * Prêt d'un bien et simulateur d'achat (ADR 0069) : calculs purs, en centimes.
 *
 * Un prêt à mensualités constantes. Le taux annuel est ramené au mois par la
 * racine douzième, comme sur les grilles des banques belges (4,87 % par an
 * donne 0,397047 % par mois), pas par une division par douze. Le résultat est
 * une estimation : l'offre de la banque fait foi (assurances, frais de dossier
 * et taux variable n'y sont pas).
 */
export type LoanTerms = { principalCents: number; ratePct: number; months: number; firstPaymentOn: string | null };

/** Taux du mois pour un taux annuel en pour cent. */
export function monthlyRate(ratePct: number): number {
  return Math.pow(1 + ratePct / 100, 1 / 12) - 1;
}

/** Mensualité non arrondie : sert aux calculs en chaîne. */
function exactPayment(principalCents: number, ratePct: number, months: number): number {
  if (principalCents <= 0 || months <= 0) return 0;
  const i = monthlyRate(ratePct);
  return i === 0 ? principalCents / months : (principalCents * i) / (1 - Math.pow(1 + i, -months));
}

/** Mensualité constante, au centime. */
export function monthlyPaymentCents(principalCents: number, ratePct: number, months: number): number {
  return Math.round(exactPayment(principalCents, ratePct, months));
}

/** Mensualités déjà échues à une date : zéro sans date de première mensualité, jamais plus que la durée. */
export function paymentsMade(loan: Pick<LoanTerms, "firstPaymentOn" | "months">, today: string): number {
  if (!loan.firstPaymentOn || loan.firstPaymentOn > today) return 0;
  const [y1, m1, d1] = loan.firstPaymentOn.split("-").map(Number) as [number, number, number];
  const [y2, m2, d2] = today.split("-").map(Number) as [number, number, number];
  const made = (y2 - y1) * 12 + (m2 - m1) + (d2 >= d1 ? 1 : 0);
  return Math.max(0, Math.min(loan.months, made));
}

/** Capital restant dû après les mensualités échues. */
export function outstandingCents(loan: LoanTerms, today: string): number {
  const made = paymentsMade(loan, today);
  if (made >= loan.months) return 0;
  const i = monthlyRate(loan.ratePct);
  const payment = exactPayment(loan.principalCents, loan.ratePct, loan.months);
  const left =
    i === 0
      ? loan.principalCents - payment * made
      : loan.principalCents * Math.pow(1 + i, made) - (payment * (Math.pow(1 + i, made) - 1)) / i;
  return Math.max(0, Math.round(left));
}

export type LoanSummary = {
  paymentCents: number;
  /** Total des intérêts sur toute la durée. */
  interestCents: number;
  outstandingCents: number;
  paymentsMade: number;
  paymentsLeft: number;
  /** Mois de la dernière mensualité (AAAA-MM), quand la première est datée. */
  lastMonth: string | null;
};

export function loanSummary(loan: LoanTerms, today: string): LoanSummary {
  const payment = monthlyPaymentCents(loan.principalCents, loan.ratePct, loan.months);
  const made = paymentsMade(loan, today);
  let lastMonth: string | null = null;
  if (loan.firstPaymentOn) {
    const [y, m] = loan.firstPaymentOn.split("-").map(Number) as [number, number];
    const index = y * 12 + (m - 1) + loan.months - 1;
    lastMonth = `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
  }
  return {
    paymentCents: payment,
    interestCents: Math.max(
      0,
      Math.round(exactPayment(loan.principalCents, loan.ratePct, loan.months) * loan.months) - loan.principalCents,
    ),
    outstandingCents: outstandingCents(loan, today),
    paymentsMade: made,
    paymentsLeft: loan.months - made,
    lastMonth,
  };
}

export type CashFigures = {
  /** Mensualités d'un mois, prêts encore en cours. */
  paymentCents: number;
  /** Ce qui reste par mois : net de l'année moins les mensualités, divisé par douze. Négatif : il faut remettre de l'argent. */
  monthlyLeftCents: number;
  /** Apport : prix et frais moins le capital emprunté ; `null` sans prix. */
  ownFundsCents: number | null;
  /** Ce qui reste sur une année, rapporté à l'apport ; `null` sans apport positif ou pour un logement utilisé sans loyer. */
  cashYieldPct: number | null;
  outstandingCents: number;
  borrowedCents: number;
};

/** L'année d'un bien une fois ses prêts comptés. */
export function cashFigures(
  property: Pick<PropertyFacts, "usedByMe">,
  figures: YearFigures,
  loans: LoanTerms[],
  today: string,
): CashFigures {
  const running = loans.filter((l) => paymentsMade(l, today) < l.months);
  const payment = running.reduce((sum, l) => sum + monthlyPaymentCents(l.principalCents, l.ratePct, l.months), 0);
  const borrowed = loans.reduce((sum, l) => sum + l.principalCents, 0);
  const ownFunds = figures.investedCents === null ? null : figures.investedCents - borrowed;
  const yearLeft = figures.netCents - payment * 12;
  const judged = !(property.usedByMe && figures.rentCents === 0);
  return {
    paymentCents: payment,
    monthlyLeftCents: Math.round(yearLeft / 12),
    ownFundsCents: ownFunds,
    cashYieldPct: judged && ownFunds !== null && ownFunds > 0 ? Math.round((yearLeft / ownFunds) * 1000) / 10 : null,
    outstandingCents: loans.reduce((sum, l) => sum + outstandingCents(l, today), 0),
    borrowedCents: borrowed,
  };
}

export type Simulation = {
  borrowedCents: number;
  paymentCents: number;
  interestCents: number;
  /** Loyer du mois moins un douzième des charges, moins la mensualité. */
  monthlyLeftCents: number;
  grossYieldPct: number | null;
  netYieldPct: number | null;
  cashYieldPct: number | null;
};

const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : null);

/** Un essai d'achat : rien n'est lu ni écrit, tout vient des champs du simulateur. */
export function simulate(input: {
  priceCents: number;
  feesCents: number;
  ownFundsCents: number;
  ratePct: number;
  months: number;
  rentCents: number;
  chargesYearCents: number;
}): Simulation {
  const invested = input.priceCents + input.feesCents;
  const borrowed = Math.max(0, invested - input.ownFundsCents);
  const payment = monthlyPaymentCents(borrowed, input.ratePct, input.months);
  const rentYear = input.rentCents * 12;
  const net = rentYear - input.chargesYearCents;
  const yearLeft = net - payment * 12;
  return {
    borrowedCents: borrowed,
    paymentCents: payment,
    interestCents:
      borrowed > 0 ? Math.max(0, Math.round(exactPayment(borrowed, input.ratePct, input.months) * input.months) - borrowed) : 0,
    monthlyLeftCents: Math.round(yearLeft / 12),
    grossYieldPct: pct(rentYear, invested),
    netYieldPct: pct(net, invested),
    cashYieldPct: input.ownFundsCents > 0 ? pct(yearLeft, input.ownFundsCents) : null,
  };
}

/** Valeur nette d'un bien pour le patrimoine : valeur (sinon prix) moins capital restant dû, à la part d'Alex. */
export function equityCents(
  property: Pick<PropertyFacts, "valueCents" | "priceCents" | "sharePct">,
  loans: LoanTerms[],
  today: string,
): number {
  const value = property.valueCents ?? property.priceCents ?? 0;
  const due = loans.reduce((sum, l) => sum + outstandingCents(l, today), 0);
  return Math.round(((value - due) * property.sharePct) / 100);
}
