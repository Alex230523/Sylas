/**
 * Plan unique 32 : les finances d'un club, calculées sans base de données (la page et les tests
 * l'importent). Trois montants à ne jamais confondre :
 *
 * - PROMIS : un sponsor ou un subside annoncé, pas encore confirmé (le montant peut manquer) ;
 * - ACCORDÉ : confirmé (convention signée, arrêté reçu) ;
 * - ENCAISSÉ : arrivé sur le compte du club, c'est-à-dire une rentrée du compte rapprochée de ce
 *   financement. Une rentrée ne peut être rapprochée qu'une fois (clé de la table) : pas de doublon.
 *
 * La saison sportive (septembre à août, `seasonOf`) borne ce qui est compté pour la saison.
 */

/** Une opportunité (étape 10B) n'est ni promise ni accordée : elle ne compte dans aucun total. */
export const FUNDING_STAGES = ["opportunity", "promised", "granted"] as const;
export type FundingStage = (typeof FUNDING_STAGES)[number];

export type FundingLine = {
  id: string;
  kind: "sponsor" | "subsidy";
  stage: FundingStage;
  amountEur: number | null;
  perYear: boolean;
  since: string | null;
  endsOn: string | null;
};
export type Installment = { id: string; dueOn: string; amountEur: number };
export type Receipt = { transactionItemId: string; bookedOn: string; amountEur: number };
export type Season = { label: string; start: string; end: string };

/** Un financement vaut pour une saison si sa période la touche ; sans date, il vaut pour toutes. */
export function inSeason(f: Pick<FundingLine, "since" | "endsOn">, season: Season): boolean {
  return (f.since ?? "0000-01-01") <= season.end && (f.endsOn ?? "9999-12-31") >= season.start;
}

/** Un financement qui commence avant la saison ou finit après : il est à cheval sur deux saisons. */
export function spansSeasons(f: Pick<FundingLine, "since" | "endsOn">, season: Season): boolean {
  return inSeason(f, season) && ((f.since !== null && f.since < season.start) || (f.endsOn !== null && f.endsOn > season.end));
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export type InstallmentState = Installment & { received: boolean };

/**
 * Les tranches d'un financement, chacune « reçue » quand les rentrées rapprochées couvrent son montant
 * et celui des tranches d'avant (dans l'ordre des dates). La prochaine tranche est la première non couverte.
 */
export function installmentStates(installments: readonly Installment[], receipts: readonly Receipt[]): InstallmentState[] {
  const received = receipts.reduce((n, r) => n + r.amountEur, 0);
  let cumulative = 0;
  return [...installments]
    .sort((a, b) => a.dueOn.localeCompare(b.dueOn))
    .map((i) => {
      cumulative = round2(cumulative + i.amountEur);
      // Un centime d'écart (frais bancaires arrondis) ne laisse pas une tranche ouverte.
      return { ...i, received: received + 0.01 >= cumulative };
    });
}

export type FundingFigures = {
  promisedEur: number | null;
  grantedEur: number | null;
  receivedEur: number;
  receivedInSeasonEur: number;
  /** Ce qui reste à recevoir d'un montant accordé ; null si le montant n'est pas connu. */
  leftEur: number | null;
  nextInstallment: Installment | null;
  installments: InstallmentState[];
};

export function fundingFigures(
  f: FundingLine,
  installments: readonly Installment[],
  receipts: readonly Receipt[],
  season: Season,
): FundingFigures {
  const receivedEur = round2(receipts.reduce((n, r) => n + r.amountEur, 0));
  const states = installmentStates(installments, receipts);
  const granted = f.stage === "granted" ? f.amountEur : null;
  return {
    promisedEur: f.stage === "promised" ? f.amountEur : null,
    grantedEur: granted,
    receivedEur,
    receivedInSeasonEur: round2(
      receipts.filter((r) => r.bookedOn >= season.start && r.bookedOn <= season.end).reduce((n, r) => n + r.amountEur, 0),
    ),
    leftEur: granted === null ? null : round2(Math.max(0, granted - receivedEur)),
    nextInstallment: states.find((s) => !s.received) ?? null,
    installments: states,
  };
}

export type SeasonFunding = {
  /** Montants accordés pour la saison (par an pour un sponsor annuel), et ce qui est seulement promis. */
  grantedEur: number;
  promisedEur: number;
  /** Combien de lignes promises n'ont pas encore de montant. */
  promisedWithoutAmount: number;
  receivedEur: number;
  count: number;
};

/** Les totaux d'une sorte (sponsors ou subsides) pour la saison. */
export function seasonFunding(
  lines: readonly { line: FundingLine; figures: FundingFigures }[],
  kind: FundingLine["kind"],
  season: Season,
): SeasonFunding {
  const mine = lines.filter((l) => l.line.kind === kind && inSeason(l.line, season));
  return {
    grantedEur: round2(mine.reduce((n, l) => n + (l.figures.grantedEur ?? 0), 0)),
    promisedEur: round2(mine.reduce((n, l) => n + (l.figures.promisedEur ?? 0), 0)),
    promisedWithoutAmount: mine.filter((l) => l.line.stage === "promised" && l.line.amountEur === null).length,
    receivedEur: round2(mine.reduce((n, l) => n + l.figures.receivedInSeasonEur, 0)),
    count: mine.filter((l) => l.line.stage !== "opportunity").length,
  };
}

/** « 4e saison », « 1re saison » : depuis quand un sponsor suit le club, en saisons commencées. */
export function seniority(since: string | null, season: Season): string | null {
  if (!since) return null;
  const firstYear = Number(since.slice(0, 4)) - (Number(since.slice(5, 7)) >= Number(season.start.slice(5, 7)) ? 0 : 1);
  const n = Number(season.start.slice(0, 4)) - firstYear + 1;
  if (n < 1) return null;
  return n === 1 ? "1re saison" : `${n}e saison`;
}
