import { matchName } from "./format";

/**
 * Communication V7, étape 09B (C10) : les cercles de « Mon réseau » et la suggestion de proximité. Règles pures,
 * explicables : chaque suggestion dit ses principaux signaux, les sources qui manquent et l'effet d'un choix
 * manuel. Ce n'est pas une mesure de l'affection ; la couronne choisie par Alex l'emporte toujours, et rien ici ne
 * modifie un lien, une étiquette de relation ou une autorisation.
 */

export const LEVELS = [1, 2, 3, 4, 5] as const;
export type Level = (typeof LEVELS)[number];
export const LEVEL_LABEL: Record<Level, string> = {
  1: "Cercle intime",
  2: "Très proche",
  3: "Relation régulière",
  4: "Connaissance",
  5: "Relation éloignée ou occasionnelle",
};
export const UNKNOWN_LABEL = "À préciser";

// ── Cercles ──────────────────────────────────────────────────────────────────────────────────

export const CIRCLES = [
  { key: "couple", label: "Couple", base: 1.0, close: true },
  { key: "famille-proche", label: "Famille proche", base: 1.6, close: true },
  { key: "amis-proches", label: "Amis proches", base: 1.8, close: true },
  { key: "famille-elargie", label: "Famille élargie", base: 2.8, close: false },
  { key: "amis", label: "Amis", base: 2.8, close: false },
  { key: "connaissances", label: "Connaissances", base: 3.8, close: false },
  { key: "ecole", label: "Anciens camarades d'école", base: 3.6, close: false },
  { key: "etudes", label: "Universités et études", base: 3.6, close: false },
  { key: "scouts", label: "Scouts", base: 3.6, close: false },
  { key: "pro", label: "Relations professionnelles", base: 3.8, close: false },
  { key: "asso", label: "Relations associatives", base: 3.8, close: false },
  { key: "sport", label: "Relations sportives", base: 3.8, close: false },
] as const;
export type CircleKey = (typeof CIRCLES)[number]["key"];
const CIRCLE = new Map<string, (typeof CIRCLES)[number]>(CIRCLES.map((c) => [c.key, c]));
/** Cercles qui ne disent rien de personnel : un gros volume d'échanges n'y vaut pas une place intime. */
const WORK_CIRCLES = new Set<string>(["pro", "asso", "sport"]);

const TYPE_CIRCLE: Record<string, CircleKey> = {
  "partenaire-vie": "couple",
  parent: "famille-proche",
  enfant: "famille-proche",
  "frere-soeur": "famille-proche",
  famille: "famille-proche",
  "grand-parent": "famille-elargie",
  "petit-enfant": "famille-elargie",
  "oncle-tante": "famille-elargie",
  "neveu-niece": "famille-elargie",
  cousin: "famille-elargie",
  "ami-proche": "amis-proches",
  ami: "amis",
  connaissance: "connaissances",
  voisin: "connaissances",
};
const FAMILY_CIRCLE: Record<string, CircleKey> = {
  professionnelle: "pro",
  commerciale: "pro",
  reseau: "pro",
  administrative: "pro",
  associative: "asso",
  sportive: "sport",
  academique: "etudes",
};
const TAG_CIRCLE: Record<string, CircleKey> = {
  partenaire: "couple",
  couple: "couple",
  famille: "famille-proche",
  ami: "amis",
  amis: "amis",
  scout: "scouts",
  scouts: "scouts",
  ecole: "ecole",
  universite: "etudes",
  unif: "etudes",
  etudes: "etudes",
};

/** Le cercle d'un type de relation pour Alex (rôle hors projet ou dans un projet). */
export function circleOfType(typeId: string, family: string): CircleKey | null {
  return TYPE_CIRCLE[typeId] ?? FAMILY_CIRCLE[family] ?? null;
}

/** Le cercle d'une étiquette de la fiche (« famille », « scouts ») ; une autre étiquette n'en crée aucun. */
export function circleOfTag(tag: string): CircleKey | null {
  return TAG_CIRCLE[matchName(tag)] ?? null;
}

/** Un groupe d'Alex : une liste manuelle de l'annuaire montrée sur la carte (16E). */
export const listGroupKey = (listId: string) => `liste:${listId}`;
export const isListGroup = (key: string) => key.startsWith("liste:");
/** Une organisation qu'Alex a choisi de montrer sur la carte (16F) ; ses membres viennent des fiches. */
export const organizationGroupKey = (organizationId: string) => `organisation:${organizationId}`;
/** Montré parce qu'Alex l'a demandé, et non déduit d'une fiche. */
const isChosenGroup = (key: string) => isListGroup(key) || key.startsWith("organisation:");

/** Le cercle de SYLAS qui porte déjà ce nom : un groupe d'Alex ne le double pas. */
export function circleNamed(name: string): string | null {
  return CIRCLES.find((c) => matchName(c.label) === matchName(name))?.label ?? null;
}

export function circleLabel(key: string, projects: ReadonlyMap<string, string>, lists?: ReadonlyMap<string, string>): string {
  if (isChosenGroup(key)) return lists?.get(key) ?? "Groupe retiré";
  if (key.startsWith("projet:")) return `Projet : ${projects.get(key.slice(7)) ?? key.slice(7)}`;
  return CIRCLE.get(key)?.label ?? "Sans cercle";
}

/**
 * Ordre d'affichage et groupe privilégié d'une personne de plusieurs groupes : le plus personnel d'abord. Un groupe créé
 * par Alex passe juste après les cercles intimes (couple, famille proche, amis proches) : sans cela, un groupe d'amis
 * resterait invisible, tous ses membres étant déjà dans la zone « Amis ».
 */
export function groupRank(key: string): number {
  if (isChosenGroup(key)) return CIRCLES.filter((c) => c.close).length - (isListGroup(key) ? 0.5 : 0.4);
  const index = CIRCLES.findIndex((c) => c.key === key);
  if (index >= 0) return index;
  return key.startsWith("projet:") ? 50 : 99;
}

/** Les groupes d'une personne, le privilégié d'abord : le choix d'Alex s'il tient encore, sinon le plus personnel. */
export function orderGroups(groups: Iterable<string>, main: string | null = null): string[] {
  return [...groups].sort((a, b) => Number(b === main) - Number(a === main) || groupRank(a) - groupRank(b) || a.localeCompare(b));
}

// ── Suggestion ───────────────────────────────────────────────────────────────────────────────

export type Signals = {
  /** Cercles déclarés (rôles pour Alex, étiquettes) et groupes de projet. */
  groups: string[];
  /** Libellés des types déclarés (« Ami proche »), pour l'explication. */
  declared: string[];
  important: boolean;
  /** Jours distincts avec un mail ou un message individuel, sur 90 jours (invitations et notes exclues). */
  exchangeDays90: number;
  /** Mois distincts avec un échange, sur 12 mois. */
  activeMonths12: number;
  mailsSent: boolean;
  mailsReceived: boolean;
  messageDays90: number;
  mailDays90: number;
  /** Appels notés (le journal d'appels n'est pas relevé). */
  callDays90: number;
  /** Jours distincts avec une rencontre confirmée (Je l'ai croisé, présence sur place), sur 12 mois. */
  metDays12: number;
  projects: number;
  firstTrace: string | null;
  lastExchange: string | null;
};

export type Suggestion = { level: Level | null; score: number | null; reasons: string[]; missing: string[] };

const round = (n: number) => Math.round(n * 10) / 10;

/**
 * Score continu (1 = le plus proche, 5 = le plus loin), puis couronne. `previous` : la dernière suggestion retenue —
 * tant que le score reste à moins de 0,6 d'elle, elle ne change pas (zone de stabilité entre deux couronnes).
 */
export function suggestProximity(s: Signals, previous: Level | null = null): Suggestion {
  const reasons: string[] = [];
  const circles = s.groups.map((g) => CIRCLE.get(g)).filter((c): c is (typeof CIRCLES)[number] => Boolean(c));
  const declared = circles.length ? Math.min(...circles.map((c) => c.base)) : null;
  const close = circles.some((c) => c.close);
  const personal = circles.some((c) => !WORK_CIRCLES.has(c.key));
  if (s.declared.length) reasons.push(`Type déclaré : ${s.declared.join(", ")}`);
  else if (circles.length) reasons.push(`Groupe : ${circles.map((c) => c.label).join(", ")}`);

  // Volumes plafonnés : des jours distincts sur 90 jours et la continuité sur douze mois, jamais un nombre de messages.
  const exchange = Math.min(1, 0.5 * (Math.min(s.exchangeDays90, 15) / 15) + 0.5 * (Math.min(s.activeMonths12, 12) / 12));
  const met = Math.min(1, s.metDays12 / 6);
  const hasActivity = s.exchangeDays90 > 0 || s.activeMonths12 > 0 || s.metDays12 > 0;
  if (s.exchangeDays90) {
    const channels = [s.mailDays90 ? "mails" : null, s.messageDays90 ? "messages" : null, s.callDays90 ? "appels notés" : null].filter(
      Boolean,
    );
    reasons.push(
      `Échanges sur 90 jours : ${s.exchangeDays90} jour${s.exchangeDays90 > 1 ? "s" : ""} distinct${s.exchangeDays90 > 1 ? "s" : ""} (${channels.join(", ")})`,
    );
  }
  if (s.activeMonths12) reasons.push(`Continuité : ${s.activeMonths12} mois sur 12 avec un échange`);
  if (s.mailsSent && s.mailsReceived) reasons.push("Réciprocité : des mails dans les deux sens");
  else if (s.mailsReceived && !s.mailsSent) reasons.push("Mails reçus seulement, sans réponse envoyée");
  if (s.metDays12) reasons.push(`Rencontres confirmées sur 12 mois : ${s.metDays12}`);
  if (s.projects) reasons.push(`Projets communs : ${s.projects}`);
  if (s.firstTrace) reasons.push(`Première trace dans SYLAS : ${s.firstTrace.slice(0, 4)} (pas forcément la première rencontre)`);
  if (s.lastExchange) reasons.push(`Dernier échange : ${s.lastExchange}`);

  let score: number | null;
  if (declared === null && !hasActivity) score = null;
  else {
    const activity = hasActivity ? 5 - 2.6 * exchange - 0.8 * met : 5;
    if (declared !== null && close) {
      score = declared;
      reasons.push("Cercle proche : jamais éloigné pour une période sans échanges");
    } else score = declared === null ? activity : Math.min(declared, activity);
    if (!personal && circles.length && score < 3) {
      score = 3;
      reasons.push("Relation seulement professionnelle ou associative : pas plus proche que « Relation régulière »");
    } else if (!circles.length && score < 3 && !s.metDays12) {
      score = 3;
      reasons.push("Sans cercle déclaré ni rencontre : pas plus proche que « Relation régulière »");
    }
    if (s.important) {
      score = Math.max(1.5, score - 1);
      reasons.push("Marquée importante dans la fiche");
    }
    score = round(Math.min(5, Math.max(1, score)));
  }

  let level: Level | null = score === null ? null : (Math.min(5, Math.max(1, Math.round(score))) as Level);
  if (level !== null && previous !== null && level !== previous && Math.abs(score! - previous) < 0.6) {
    level = previous;
    reasons.push("Score à la limite de deux couronnes : la place précédente est gardée");
  }
  const missing = ["appels (seuls ceux notés comptent)", "voyages communs", "activités régulières communes"];
  if (!hasActivity && declared === null) missing.unshift("aucun échange ni cercle connu");
  return { level, score, reasons, missing };
}

// ── Questions concrètes ──────────────────────────────────────────────────────────────────────

export const PLACEMENT_QUESTIONS = ["proche", "garder"] as const;
export type PlacementQuestion = (typeof PLACEMENT_QUESTIONS)[number];

/**
 * La question utile à poser sur une place, s'il y en a une (étape 16C). « proche » : des échanges très réguliers, retenus à
 * « Relation régulière » parce que tout y est professionnel ou associatif. « garder » : une place proche alors que des
 * échanges ont existé et se sont arrêtés ; sans aucune trace, SYLAS ne sait pas, il ne demande donc rien.
 * `level` : la couronne qu'un « oui » fixe. Rien pour une place déjà choisie ou une question déjà répondue.
 */
export function placementQuestion(
  s: Signals,
  suggested: Level | null,
  manual: boolean,
  closed: readonly string[],
): { question: PlacementQuestion; level: Level } | null {
  if (manual || suggested === null) return null;
  const circles = s.groups.filter((g) => CIRCLE.has(g));
  const onlyWork = circles.every((c) => WORK_CIRCLES.has(c)) && (circles.length > 0 || s.projects > 0);
  if (!closed.includes("proche") && suggested === 3 && onlyWork && s.exchangeDays90 >= 10 && s.activeMonths12 >= 6)
    return { question: "proche", level: 2 };
  if (!closed.includes("garder") && suggested <= 2 && s.lastExchange && s.exchangeDays90 === 0 && s.metDays12 === 0)
    return { question: "garder", level: suggested };
  return null;
}

/** La place affichée : le choix d'Alex l'emporte sur la suggestion. */
export function placedLevel(manual: Level | null, suggested: Level | null): Level | null {
  return manual ?? suggested;
}
