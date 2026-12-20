import "server-only";
import { payoutYears, payoutsOfYear, receiptGap, PAYOUT_KINDS, type PayoutKind, type YearPayouts } from "@/domains/business/format";
import type { PersonalIncome, PayoutReceipt } from "@/domains/business/personal-income";
import {
  paramId,
  paramOn,
  paramsOf,
  TAX_NOTES,
  validationKey,
  validationOf,
  type TaxParam,
  type TaxParamKey,
} from "@/domains/business/tax-notes";

/**
 * Plan unique 34 : « Ce que Prêt me rapporte » pour chaque exercice (année de revenus). Brut, précompte
 * retenu (celui du relevé) et net sont séparés ; un repère fiscal n'entre dans un calcul (la jauge du
 * plafond) qu'une fois validé par Alex pour cette année et cette valeur.
 */

export type ParamView = Omit<TaxParam, "sources"> & {
  id: string;
  validationKey: string;
  sources: { title: string; url: string; official: boolean }[];
  validatedOn: string | null;
};

export type PayoutLine = {
  id: string;
  kind: PayoutKind;
  paidOn: string;
  grossEur: number;
  withholdingRate: number | null;
  withheldEur: number | null;
  netEur: number | null;
  note: string | null;
  receipt: PayoutReceipt | null;
  /** Rentrée rapprochée moins le net attendu ; null si le net n'est pas connu. */
  gap: number | null;
  corrected: boolean;
};

export type PayoutYearView = {
  year: number;
  totals: YearPayouts;
  lines: PayoutLine[];
  royaltiesCap: ParamView | null;
  royaltiesShare: ParamView | null;
  royaltiesWithholding: ParamView | null;
  dividendWithholding: ParamView | null;
  vvprbis: ParamView[];
  exemption: ParamView | null;
};

export type PayoutsView = {
  /** L'exercice montré à l'ouverture : l'année en cours. */
  current: number;
  years: PayoutYearView[];
  /** Brut, retenu et net de chaque année où un versement a été noté. */
  history: { year: number; grossEur: number; withheldEur: number; netEur: number | null; unknown: number }[];
  notes: { title: string; text: string; sources: { title: string; url: string; official: boolean }[]; uncertain: boolean }[];
  personalBudgets: number;
  candidates: PayoutReceipt[];
  /** Précompte proposé à la saisie, seulement depuis un repère validé ; sinon le champ reste vide. */
  defaults: Record<PayoutKind, number | null>;
};

const round2 = (n: number) => Math.round(n * 100) / 100;

export function buildPayouts(income: PersonalIncome, today: string): PayoutsView {
  const current = Number(today.slice(0, 4));
  const view = (p: TaxParam | null): ParamView | null =>
    p
      ? {
          ...p,
          id: paramId(p),
          validationKey: validationKey(p),
          sources: p.sources.map((s) => ({ ...s })),
          validatedOn: validationOf(p, income.validations)?.validatedOn ?? null,
        }
      : null;
  const one = (key: TaxParamKey, year: number) => view(paramsOf(key, year)[0] ?? null);
  const years = [...new Set([current, ...payoutYears(income.payouts)])].sort((a, b) => b - a);
  const validRate = (key: TaxParamKey): number | null => {
    const p = view(paramOn(key, today));
    return p?.validatedOn ? p.value : null;
  };
  const defaults = Object.fromEntries(PAYOUT_KINDS.map((k) => [k, null])) as Record<PayoutKind, number | null>;
  defaults.royalties = validRate("royalties.withholding");
  defaults.dividend = validRate("dividend.withholding");
  return {
    current,
    years: years.map((year) => ({
      year,
      totals: payoutsOfYear(income.payouts, year),
      lines: income.payouts
        .filter((p) => p.paidOn.startsWith(`${year}-`))
        .map((p) => {
          const withheldEur = p.withholdingRate === null ? null : round2(p.grossEur * p.withholdingRate);
          return {
            id: p.id,
            kind: p.kind,
            paidOn: p.paidOn,
            grossEur: p.grossEur,
            withholdingRate: p.withholdingRate,
            withheldEur,
            netEur: withheldEur === null ? null : round2(p.grossEur - withheldEur),
            note: p.note,
            receipt: p.receipt,
            gap: p.receipt ? receiptGap(p, p.receipt.amountEur) : null,
            corrected: p.corrected,
          };
        }),
      royaltiesCap: one("royalties.cap", year),
      royaltiesShare: one("royalties.relative_share", year),
      royaltiesWithholding: one("royalties.withholding", year),
      dividendWithholding: one("dividend.withholding", year),
      vvprbis: paramsOf("dividend.vvprbis", year).map((p) => view(p)!),
      exemption: one("dividend.exemption", year),
    })),
    history: payoutYears(income.payouts).map((year) => {
      const t = payoutsOfYear(income.payouts, year);
      return { year, grossEur: t.grossEur, withheldEur: t.withheldEur, netEur: t.netEur, unknown: t.unknown };
    }),
    notes: TAX_NOTES.map((n) => ({ ...n, sources: n.sources.map((s) => ({ ...s })), uncertain: n.uncertain ?? false })),
    personalBudgets: income.personalBudgets.length,
    candidates: income.candidates,
    defaults,
  };
}
