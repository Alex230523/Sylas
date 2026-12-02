import type { TriageMailInput, TriageResult } from "../prompts/triage-mail";
import { EVAL_ACCOUNTS, type TriageCase, type TriageExpectation } from "./triage-cases";

/**
 * Notation du jeu de test du tri (logique pure, testée dans
 * tests/unit/ai-eval.test.ts ; l'appel à Claude est dans scripts/ai-eval.ts).
 *
 * Chaque cas vérifie ses critères (type, urgence et contexte toujours ; les
 * autres quand le cas les précise). Un critère passe si sa part de réussite
 * atteint son seuil : c'est la barre qu'un nouveau prompt ou un nouveau
 * modèle doit franchir avant d'être activé.
 */
export const CRITERIA = ["type", "urgency", "context", "dueOn", "needsReply", "parcel", "appRequest"] as const;
export type Criterion = (typeof CRITERIA)[number];

export const CRITERIA_LABELS: Record<Criterion, string> = {
  type: "Type",
  urgency: "Urgence",
  context: "Contexte",
  dueOn: "Échéance",
  needsReply: "Réponse attendue",
  parcel: "Colis",
  appRequest: "Demande d'utilisateur",
};

/** Part minimale de réussite par critère. */
export const THRESHOLDS: Record<Criterion, number> = {
  type: 0.9,
  urgency: 0.8,
  context: 0.85,
  dueOn: 0.8,
  needsReply: 0.85,
  parcel: 0.9,
  appRequest: 0.9,
};

export type Scores = Partial<Record<Criterion, boolean>>;
export type CaseResult = { id: string; scores: Scores; error?: string };
export type Summary = Record<Criterion, { checked: number; passed: number; rate: number }>;

const WEEKDAY = new Intl.DateTimeFormat("fr-BE", { weekday: "long", timeZone: "Europe/Brussels" });

/** Le mail d'un cas, présenté à Claude comme le fait le tri (src/domains/mail/triage.ts). */
export function caseInput(c: TriageCase): TriageMailInput {
  const account = EVAL_ACCOUNTS[c.account];
  // Les cas sont en novembre : heure d'hiver à Bruxelles (UTC+1).
  const receivedAt = new Date(`${c.at}:00+01:00`);
  return {
    receivedAt,
    receivedOn: c.at.slice(0, 10),
    weekday: WEEKDAY.format(receivedAt),
    accountLabel: account.label,
    accountContextId: account.contextId,
    from: c.from,
    to: c.to ?? `Alex <${account.address}>`,
    cc: c.cc ?? "",
    subject: c.subject,
    mailingList: c.mailingList ?? false,
    attachments: c.attachments ?? [],
    body: c.body,
  };
}

/** Critères vérifiés par une attente (type, urgence et contexte toujours). */
export function checkedCriteria(expect: TriageExpectation): Criterion[] {
  return CRITERIA.filter((c) => c === "type" || c === "urgency" || c === "context" || expect[c] !== undefined);
}

export function scoreCase(expect: TriageExpectation, actual: TriageResult): Scores {
  const urgencies = Array.isArray(expect.urgency) ? expect.urgency : [expect.urgency];
  const scores: Scores = {
    type: actual.type === expect.type,
    urgency: urgencies.includes(actual.urgency),
    context: actual.context === expect.context,
  };
  if (expect.dueOn !== undefined) scores.dueOn = actual.dueOn === expect.dueOn;
  if (expect.needsReply !== undefined) scores.needsReply = actual.needsReply === expect.needsReply;
  if (expect.parcel !== undefined) {
    scores.parcel =
      expect.parcel === null
        ? actual.parcel === null
        : actual.parcel !== null && (!expect.parcel.status || actual.parcel.status === expect.parcel.status);
  }
  if (expect.appRequest !== undefined) {
    scores.appRequest = expect.appRequest === null ? actual.appRequest === null : actual.appRequest?.app === expect.appRequest.app;
  }
  return scores;
}

/** Un appel en échec (réponse illisible, refus) échoue sur tous les critères du cas. */
export function failedScores(expect: TriageExpectation): Scores {
  return Object.fromEntries(checkedCriteria(expect).map((c) => [c, false]));
}

export function summarize(results: readonly CaseResult[]): Summary {
  const summary = Object.fromEntries(CRITERIA.map((c) => [c, { checked: 0, passed: 0, rate: 1 }])) as Summary;
  for (const result of results) {
    for (const criterion of CRITERIA) {
      const score = result.scores[criterion];
      if (score === undefined) continue;
      summary[criterion].checked++;
      if (score) summary[criterion].passed++;
    }
  }
  for (const criterion of CRITERIA) {
    const s = summary[criterion];
    s.rate = s.checked ? s.passed / s.checked : 1;
  }
  return summary;
}

/** Critères sous leur seuil (liste vide : le prompt et le modèle peuvent être activés). */
export function belowThreshold(summary: Summary): Criterion[] {
  return CRITERIA.filter((c) => summary[c].checked > 0 && summary[c].rate < THRESHOLDS[c]);
}
