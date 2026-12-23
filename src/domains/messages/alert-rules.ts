/**
 * Communication V7, étape 09E (MSG9) : quelle règle décide d'une alerte de message, et pourquoi. Pur : la relève,
 * l'aperçu des réglages et les tests appellent la même fonction.
 *
 * Ordre : la confidentialité (mode privé, conversation exclue), puis la tranquillité et ses exceptions explicites,
 * puis les préférences ordinaires, de la plus précise à la plus générale.
 */
export const RULE_SCOPES = ["conversation", "contact", "projet", "plateforme"] as const;
export type RuleScope = (typeof RULE_SCOPES)[number];
export const RULE_SCOPE_LABEL: Record<RuleScope, string> = {
  conversation: "Conversation",
  contact: "Contact",
  projet: "Projet",
  plateforme: "Plateforme",
};
export type AlertMode = "notify" | "silent";
export type AlertRule = { id: string; scope: RuleScope; target: string; mode: AlertMode; throughQuiet: boolean };
export type AlertSubject = {
  threadId: string | null;
  personId: string | null;
  contextId: string | null;
  platform: string;
  privateMode: boolean;
  excluded: boolean;
  /** Seulement une conversation directe : le rôle d'un participant ne décide pas pour tout un groupe. */
  direct: boolean;
};
export type AlertDecision = {
  alert: boolean;
  /** La règle gagnante ; null : le réglage général ou une protection. */
  rule: AlertRule | null;
  reason: string;
};

const targetOf = (s: AlertSubject, scope: RuleScope) =>
  scope === "conversation"
    ? s.threadId
    : scope === "contact"
      ? s.direct
        ? s.personId
        : null
      : scope === "projet"
        ? s.contextId
        : s.platform;

/** Les règles qui visent cette conversation, de la plus précise à la plus générale. */
export function matchingRules(rules: readonly AlertRule[], subject: AlertSubject): AlertRule[] {
  return RULE_SCOPES.flatMap((scope) => rules.filter((r) => r.scope === scope && r.target === targetOf(subject, scope)));
}

export function decideAlert(
  subject: AlertSubject,
  rules: readonly AlertRule[],
  options: { defaultMode: AlertMode; quiet: string | null },
): AlertDecision {
  if (subject.excluded) return { alert: false, rule: null, reason: "Conversation exclue de SYLAS." };
  if (subject.privateMode) return { alert: false, rule: null, reason: "Mode privé : aucune alerte, quelle que soit la règle." };
  const matching = matchingRules(rules, subject);
  const winner = matching[0] ?? null;
  const because = (r: AlertRule) => `Règle « ${RULE_SCOPE_LABEL[r.scope]} »${matching.length > 1 ? ", la plus précise" : ""}`;
  if (winner?.mode === "silent") return { alert: false, rule: winner, reason: `${because(winner)} : silencieuse.` };
  if (options.quiet) {
    // Une exception plus générale vaut encore, tant qu'aucune règle plus précise ne fait taire la conversation.
    const silentAt = matching.findIndex((r) => r.mode === "silent");
    const exception = matching.find((r, i) => r.throughQuiet && (silentAt === -1 || i < silentAt));
    return exception
      ? {
          alert: true,
          rule: exception,
          reason: `Exception « ${RULE_SCOPE_LABEL[exception.scope]} » : sonne aussi pendant la tranquillité (${options.quiet}).`,
        }
      : { alert: false, rule: null, reason: `Période de tranquillité : ${options.quiet}. Rien n'est rattrapé ensuite.` };
  }
  if (winner) return { alert: true, rule: winner, reason: `${because(winner)} : alerte.` };
  return options.defaultMode === "notify"
    ? { alert: true, rule: null, reason: "Réglage général : alerte." }
    : { alert: false, rule: null, reason: "Réglage général : silencieux." };
}

// ── Périodes de tranquillité ─────────────────────────────────────────────────────────────────

export type QuietPeriod = { id: string; days: number[]; startsAt: string; endsAt: string };

/** `weekday` : 1 = lundi … 7 = dimanche ; `time` : « HH:MM », heure de Bruxelles. Plusieurs périodes se cumulent. */
export function quietPeriodAt(periods: readonly QuietPeriod[], weekday: number, time: string): QuietPeriod | null {
  const yesterday = weekday === 1 ? 7 : weekday - 1;
  return (
    periods.find((p) =>
      p.startsAt < p.endsAt
        ? p.days.includes(weekday) && time >= p.startsAt && time < p.endsAt
        : (p.days.includes(weekday) && time >= p.startsAt) || (p.days.includes(yesterday) && time < p.endsAt),
    ) ?? null
  );
}

// ── Contenu ──────────────────────────────────────────────────────────────────────────────────

export const ALERT_FIELDS = ["nom", "plateforme", "projet", "debut", "resume", "priorite", "action"] as const;
export type AlertField = (typeof ALERT_FIELDS)[number];
export const ALERT_FIELD_LABEL: Record<AlertField, string> = {
  nom: "Nom",
  plateforme: "Plateforme",
  projet: "Projet",
  debut: "Début du message",
  resume: "Résumé (nombre de messages)",
  priorite: "Priorité",
  action: "Action demandée",
};
export type AlertFacts = {
  name: string | null;
  platform: string;
  project: string | null;
  excerpt: string | null;
  unread: number;
  priority: boolean;
  due: string | null;
};
export const GENERIC_ALERT = { title: "Messages", body: "De nouveaux messages sont arrivés." } as const;
const BODY_MAX = 140;

/**
 * Ce que l'écran verrouillé affiche. Sans l'affichage détaillé, seulement qu'un message est arrivé. Avec, les champs
 * choisis ; ce qui appelle un geste d'abord, et le début du message prend la place qui reste.
 */
export function alertContent(detailed: boolean, fields: readonly AlertField[], facts: AlertFacts): { title: string; body: string } {
  if (!detailed || !fields.length) return { ...GENERIC_ALERT };
  const has = (f: AlertField) => fields.includes(f);
  const title = has("nom") && facts.name ? facts.name : has("plateforme") ? facts.platform : GENERIC_ALERT.title;
  const parts = [
    has("priorite") && facts.priority ? "Prioritaire" : null,
    has("action") && facts.due ? `Réponse attendue avant le ${facts.due.split("-").reverse().join("/")}` : null,
    has("plateforme") && title !== facts.platform ? facts.platform : null,
    has("projet") ? facts.project : null,
    has("resume") && facts.unread > 0 ? `${facts.unread} message${facts.unread > 1 ? "s" : ""} non lu${facts.unread > 1 ? "s" : ""}` : null,
  ].filter((p): p is string => Boolean(p));
  const head = parts.join(" · ");
  const room = BODY_MAX - head.length - (head ? 3 : 0);
  const text = has("debut") && facts.excerpt ? facts.excerpt.replace(/\s+/g, " ").trim() : "";
  const excerpt = text && room >= 20 ? (text.length > room ? `${text.slice(0, room - 1).trimEnd()}…` : text) : "";
  return { title: title.slice(0, 80), body: ([head, excerpt].filter(Boolean).join(" · ") || "Nouveau message").slice(0, BODY_MAX) };
}

// ── Gestes ───────────────────────────────────────────────────────────────────────────────────

export type RowGesture = "archiver" | "lu" | "aucun";
export type Gestures = {
  swipeLeft: RowGesture;
  swipeRight: RowGesture;
  bubbleSwipe: boolean;
  longPress: boolean;
  doubleTap: "actions" | "repondre" | "aucun";
  pullRefresh: boolean;
};
