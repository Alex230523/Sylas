import { addDays } from "../../lib/time";
import { fold, type Citation } from "./coverage-extract";

/**
 * Assurance de l'employeur et remboursements (plan unique 38) : ce qui se
 * calcule sans la base. Un contrat de travail qui MENTIONNE une assurance
 * collective ne prouve aucune garantie : SYLAS le relève, propose une fiche
 * « à confirmer », et réclame l'annexe qui dit ce qui est couvert.
 */

const MAX_EXCERPT = 240;
const excerpt = (line: string) => {
  const clean = line.replace(/\s+/g, " ").trim();
  return clean.length > MAX_EXCERPT ? `${clean.slice(0, MAX_EXCERPT - 1)}…` : clean;
};

type Line = { page: number; text: string; folded: string };
function linesOf(pages: readonly string[]): Line[] {
  return pages.flatMap((text, i) =>
    text
      .split("\n")
      .map((t) => t.replace(/\s+/g, " ").trim())
      .filter(Boolean)
      .map((t) => ({ page: i + 1, text: t, folded: fold(t) })),
  );
}

/** Un contrat de travail se reconnaît à ses mots, pas à son nom de fichier. */
export function isEmploymentContract(pages: readonly string[]): boolean {
  const text = fold(pages.join("\n"));
  if (/\bcontrat de travail\b|\bcontrat d'emploi\b/.test(text)) return true;
  return /\bemployeur\b/.test(text) && /\b(travailleur|travailleuse|salarie|employe|ouvrier)\b/.test(text);
}

const INSURANCE =
  /\bassurance (groupe|de groupe|collective|hospitalisation|soins de sante|complementaire)\b|\bplan (de pension|cafeteria)\b|\bcouverture (medicale|soins de sante|hospitalisation)\b|\bassurance (revenu garanti|incapacite)\b/;
const ANNEX =
  /\b(annexe\s*(n°|no)?\s*([0-9]+|[ivx]+|[a-z])\b|annexe\b|reglement (de l'assurance|du plan|d'assurance)[^,.;]*|conditions (generales|particulieres) (de l'assurance|du plan|de la police)|police collective)/;

export type EmploymentHint = {
  /** Les lignes qui parlent d'une assurance collective, avec leur page. */
  mentions: Citation[];
  /** Les documents auxquels le contrat renvoie pour le détail (« annexe 3 », « règlement de l'assurance groupe »). */
  annexes: { label: string; citation: Citation }[];
};

/**
 * Relève une éventuelle assurance collective dans un contrat de travail, et
 * les annexes qu'il cite pour la décrire. Rien si ce n'est pas un contrat de
 * travail, ou s'il ne parle d'aucune assurance.
 */
export function employmentInsuranceHint(pages: readonly string[]): EmploymentHint | null {
  if (!isEmploymentContract(pages)) return null;
  const lines = linesOf(pages);
  const mentions: Citation[] = [];
  const annexes: EmploymentHint["annexes"] = [];
  lines.forEach((line, index) => {
    if (!INSURANCE.test(line.folded)) return;
    mentions.push({ page: line.page, excerpt: excerpt(line.text) });
    // L'annexe se cite dans la même ligne ou la suivante (« … selon le règlement repris en annexe 3 »).
    for (const candidate of [line, lines[index + 1]].filter((l): l is Line => !!l && l.page === line.page)) {
      const m = candidate.folded.match(ANNEX);
      if (!m) continue;
      const label = m[0].replace(/\s+/g, " ").trim();
      if (!annexes.some((a) => a.label === label))
        annexes.push({ label, citation: { page: candidate.page, excerpt: excerpt(candidate.text) } });
    }
  });
  return mentions.length ? { mentions, annexes } : null;
}

// ── Délais et suivi des demandes ───────────────────────────────────────────

export type DelayClause = { days: number } | { months: number };

/** « dans les 30 jours », « endéans 2 mois », « au plus tard 6 semaines après » ; null si la clause ne dit pas de durée. */
export function parseDelay(clause: string): DelayClause | null {
  const text = fold(clause);
  // Un stage d'attente ou une carence n'est pas un délai pour déclarer : ce serait une échéance supposée.
  if (/stage d'attente|delai d'attente|carence/.test(text)) return null;
  const m = text.match(/\b(\d{1,3})\s*(jours?|semaines?|mois)\b/);
  if (!m) return null;
  const n = Number(m[1]);
  if (!n) return null;
  if (m[2]!.startsWith("jour")) return { days: n };
  if (m[2]!.startsWith("semaine")) return { days: n * 7 };
  return { months: n };
}

/** La date limite : le fait déclencheur plus le délai de la clause vérifiée. */
export function deadlineFrom(triggerOn: string, delay: DelayClause): string {
  if ("days" in delay) return addDays(triggerOn, delay.days);
  const [y, m, d] = triggerOn.split("-").map(Number) as [number, number, number];
  const target = new Date(Date.UTC(y, m - 1 + delay.months, 1));
  // Le 31 janvier plus un mois tombe le dernier jour de février, pas en mars.
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, last));
  return target.toISOString().slice(0, 10);
}

/** Le rappel tombe une semaine avant la limite, mais jamais avant le fait ni dans le passé, ni après la limite. */
export function reminderOn(deadline: string, triggerOn: string, today: string): string {
  const latest = [addDays(deadline, -7), triggerOn, today].sort().at(-1)!;
  return latest > deadline ? deadline : latest;
}

export const CLAIM_STATUSES = ["to_prepare", "sent", "info_requested", "reimbursed", "refused"] as const;
export type ClaimStatus = (typeof CLAIM_STATUSES)[number];
export const CLAIM_STATUS_LABELS: Record<ClaimStatus, string> = {
  to_prepare: "À préparer",
  sent: "Envoyé",
  info_requested: "Complément demandé",
  reimbursed: "Remboursé",
  refused: "Refusé",
};

/** Les passages permis : on ne saute pas d'« à préparer » à « remboursé » sans avoir envoyé. */
const NEXT: Record<ClaimStatus, readonly ClaimStatus[]> = {
  to_prepare: ["sent"],
  sent: ["info_requested", "reimbursed", "refused", "to_prepare"],
  info_requested: ["sent", "refused"],
  reimbursed: ["sent"],
  refused: ["sent"],
};
export function canMove(from: ClaimStatus, to: ClaimStatus): boolean {
  return NEXT[from].includes(to);
}
export function nextStatuses(from: ClaimStatus): readonly ClaimStatus[] {
  return NEXT[from];
}

/** Ce qui attend encore Alex : préparer, ou envoyer un complément. Le reste ne mérite plus de rappel. */
export function needsReminder(status: ClaimStatus): boolean {
  return status === "to_prepare" || status === "info_requested";
}

/** Faits déclencheurs : des libellés neutres, sans diagnostic. */
export const TRIGGER_KINDS = {
  hospitalisation: "Hospitalisation",
  consultation: "Consultation",
  pharmacie: "Pharmacie",
  dentaire: "Soins dentaires",
  optique: "Optique",
  autre: "Autre",
} as const;
export type TriggerKind = keyof typeof TRIGGER_KINDS;
export const TRIGGER_KIND_IDS = Object.keys(TRIGGER_KINDS) as [TriggerKind, ...TriggerKind[]];

/** Le titre d'un rappel dans les tâches et l'agenda : rien de médical, ni le fait, ni la garantie. */
export const REMINDER_TITLES = {
  prepare: "Demande de remboursement à envoyer",
  complement: "Complément de remboursement à envoyer",
} as const;
