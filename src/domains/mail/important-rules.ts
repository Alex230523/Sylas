import { daysBetween } from "../../lib/time";

/**
 * Suggérer « Important » (V7 M5, étape 11B) : règles pures et explicables, sans IA de plus (les signaux viennent du tri
 * déjà fait et du carnet). Être connu ne suffit jamais : il faut aussi que le mail demande quelque chose.
 */
export type SenderWeight = { personId: string; label: string };

export type ImportantFacts = {
  urgency: number | null;
  type: string | null;
  needsReply: boolean;
  /** Alex a déjà écrit dans le fil après ce mail. */
  answered: boolean;
  dueOn: string | null;
  person: SenderWeight | null;
};

export type SignalKind = "urgent" | "due" | "reply" | "action" | "person";
export type ImportantSignal = { key: string; kind: SignalKind };

/** Tous les signaux d'un mail, qu'ils suffisent ou non : ce sont eux qu'un refus écarte. */
export function importantSignals(f: ImportantFacts): ImportantSignal[] {
  if (f.type === "newsletter") return [];
  const out: ImportantSignal[] = [];
  if ((f.urgency ?? 0) >= 4) out.push({ key: "urgent", kind: "urgent" });
  if (f.dueOn) out.push({ key: `due:${f.dueOn}`, kind: "due" });
  if (f.needsReply && !f.answered) out.push({ key: "reply", kind: "reply" });
  if ((f.type === "action" || f.urgency === 3) && !f.answered) out.push({ key: "action", kind: "action" });
  if (f.person) out.push({ key: `person:${f.person.personId}`, kind: "person" });
  return out;
}

/** Les signaux qui font une suggestion, une fois écartés ceux qu'Alex a déjà refusés ; vide : rien à proposer. */
export function importantReasons(f: ImportantFacts, dismissed: ReadonlySet<string>, today: string): ImportantSignal[] {
  const days = f.dueOn ? daysBetween(today, f.dueOn) : null;
  const signals = importantSignals(f).filter((s) => !dismissed.has(s.key) && (s.kind !== "due" || (days! >= -14 && days! <= 14)));
  const has = (kind: SignalKind) => signals.some((s) => s.kind === kind);
  const asks = has("reply") || has("action") || has("due");
  return has("urgent") || (has("due") && days! <= 3) || (has("person") && asks) ? signals : [];
}

const WEIGHT: Record<SignalKind, number> = { urgent: 50, due: 25, person: 20, reply: 15, action: 10 };
export const importantScore = (reasons: ImportantSignal[]) => reasons.reduce((n, r) => n + WEIGHT[r.kind], 0);
