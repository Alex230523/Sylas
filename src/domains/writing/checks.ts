import { weekdayMismatches } from "../mail/compose-checks";
import type { Language } from "./language";
import { overlaps, protectedSpans } from "./protect";

/**
 * Corrections locales de l'assistant de rédaction (Communication V7, M10) — fichier pur, sans réseau ni IA.
 *
 * Elles couvrent ce qu'une règle écrite sait dire sans se tromper souvent : espaces et ponctuation, mot répété,
 * fautes de frappe courantes, majuscule après un point, répétitions proches, phrase très longue, formule lourde,
 * jour de la semaine qui ne correspond pas à la date. Chaque suggestion dit son original, son remplacement (ou
 * aucun, quand seul Alex peut trancher) et une courte raison. Seules les corrections « objectives » entrent dans
 * « Tout corriger » ; le reste se décide une à une. Rien ne touche un lien, une adresse, un nombre ou un code.
 */
export const CATEGORIES = ["spelling", "grammar", "style", "clarity", "optional"] as const;
export type Category = (typeof CATEGORIES)[number];

/** Le nom de chaque catégorie, lisible sans la couleur du soulignement. */
export const CATEGORY_LABEL: Record<Category, string> = {
  spelling: "Orthographe",
  grammar: "Grammaire et ponctuation",
  style: "Style",
  clarity: "Clarté",
  optional: "Amélioration facultative",
};

export type Suggestion = {
  /** Stable pour un même passage dans un même texte : sert de clé d'écran et de repère pour « Ignorer ». */
  id: string;
  rule: string;
  category: Category;
  start: number;
  end: number;
  original: string;
  /** `null` : rien à remplacer automatiquement, la suggestion signale seulement. */
  replacement: string | null;
  reason: string;
  /** Correction sans débat possible : elle peut entrer dans « Tout corriger ». */
  objective: boolean;
};

type Draft = Omit<Suggestion, "id">;

const NBSP = "\u00a0";

const TYPOS: Record<Language, Record<string, string>> = {
  fr: {
    acceuil: "accueil",
    apeller: "appeler",
    appeller: "appeler",
    aquérir: "acquérir",
    bizzare: "bizarre",
    connection: "connexion",
    deja: "déjà",
    developpement: "développement",
    dévelopement: "développement",
    etre: "être",
    evenement: "événement",
    interessant: "intéressant",
    interressant: "intéressant",
    language: "langage",
    malgrés: "malgré",
    occurence: "occurrence",
    addresse: "adresse",
    parmis: "parmi",
    resultat: "résultat",
    reunion: "réunion",
    tres: "très",
    voila: "voilà",
    "a cause": "à cause",
    "a partir": "à partir",
    "ca va": "ça va",
  },
  en: {
    teh: "the",
    recieve: "receive",
    seperate: "separate",
    occured: "occurred",
    definately: "definitely",
    untill: "until",
    wich: "which",
    adress: "address",
    accomodate: "accommodate",
    tommorow: "tomorrow",
    begining: "beginning",
    thier: "their",
    alot: "a lot",
    wierd: "weird",
    goverment: "government",
  },
  nl: {
    eigelijk: "eigenlijk",
    eingelijk: "eigenlijk",
    gefeliciteert: "gefeliciteerd",
    hopenlijk: "hopelijk",
    probleemen: "problemen",
    alsjeblief: "alsjeblieft",
    bijvoorbeel: "bijvoorbeeld",
    natuurlik: "natuurlijk",
    misschein: "misschien",
  },
};

const WORDY: Record<Language, [RegExp, string, string][]> = {
  fr: [
    [/\bau jour d['’]aujourd['’]hui\b/giu, "aujourd'hui", "pléonasme"],
    [/\bmonter en haut\b/giu, "monter", "pléonasme"],
    [/\bdescendre en bas\b/giu, "descendre", "pléonasme"],
    [/\bvoire même\b/giu, "voire", "pléonasme"],
    [/\bsuite à\b/giu, "après", "« suite à » est critiqué dans un écrit soigné"],
  ],
  en: [
    [/\bin order to\b/giu, "to", "plus court"],
    [/\bat this point in time\b/giu, "now", "plus court"],
  ],
  nl: [[/\bop dit moment in de tijd\b/giu, "nu", "korter"]],
};

/** Deux mots identiques qui se suivent légitimement. */
const DOUBLE_OK = new Set(["nous", "vous", "had", "that", "die", "dat"]);
const ABBREVIATIONS = /\b(etc|p\.ex|ex|cf|env|approx|vs|e\.g|i\.e|m|mme|mr|mrs|dr|st|no|nr|bv|o\.a|enz)\.$/iu;
const SHORT = new Set(
  "alors aussi autre avoir avant bonjour cette comme dans encore entre faire leurs merci notre parce pendant peut plus pour quand quelque sans semaine votre vraiment about after again before could their there these those which would where while being should other zijn hebben worden kunnen omdat welke waren deze onze".split(
    " ",
  ),
);
export const LONG_SENTENCE = 35;

const keepCase = (original: string, replacement: string) =>
  original[0] && original[0] === original[0].toUpperCase() && original[0] !== original[0].toLowerCase()
    ? replacement[0]!.toUpperCase() + replacement.slice(1)
    : replacement;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+");

/** Toutes les suggestions locales d'un texte, dans l'ordre du texte, sans chevauchement. */
export function localSuggestions(text: string, language: Language, today: string): Suggestion[] {
  const out: Draft[] = [];
  const add = (d: Draft) => out.push(d);

  for (const m of text.matchAll(/(?<=\S)( {2,})(?=\S)/g))
    add({
      rule: "double-space",
      category: "grammar",
      start: m.index,
      end: m.index + m[1]!.length,
      original: m[1]!,
      replacement: " ",
      reason: "Espace en double",
      objective: true,
    });

  for (const m of text.matchAll(/(?<=\p{L})( +)(?=[,.](?![.\d]))/gu))
    add({
      rule: "space-before",
      category: "grammar",
      start: m.index,
      end: m.index + m[1]!.length,
      original: m[1]!,
      replacement: "",
      reason: "Pas d'espace avant une virgule ou un point",
      objective: true,
    });

  for (const m of text.matchAll(/(?<=\p{L} ?)([,;!?])(?=\p{L})/gu))
    add({
      rule: "space-after",
      category: "grammar",
      start: m.index,
      end: m.index + 1,
      original: m[1]!,
      replacement: `${m[1]} `,
      reason: "Une espace après la ponctuation",
      objective: true,
    });
  for (const m of text.matchAll(/(?<=\p{Ll}{3})\.(?=\p{Lu}\p{Ll})/gu))
    add({
      rule: "space-after",
      category: "grammar",
      start: m.index,
      end: m.index + 1,
      original: ".",
      replacement: ". ",
      reason: "Une espace après le point",
      objective: true,
    });

  if (language === "fr") {
    for (const m of text.matchAll(/(?<=\p{L})(:)(?=\s|$|\p{L})/gu))
      add({
        rule: "fr-colon",
        category: "grammar",
        start: m.index,
        end: m.index + 1,
        original: ":",
        replacement: /\p{L}/u.test(text[m.index + 1] ?? "") ? `${NBSP}: ` : `${NBSP}:`,
        reason: "En français, une espace avant les deux-points",
        objective: true,
      });
    for (const m of text.matchAll(/(?<=\p{L})([;!?])(?=\s|$)/gu))
      add({
        rule: "fr-high-punct",
        category: "optional",
        start: m.index,
        end: m.index + 1,
        original: m[1]!,
        replacement: `${NBSP}${m[1]}`,
        reason: "Typographie française : une espace fine avant ; ! ?",
        objective: false,
      });
  }

  for (const m of text.matchAll(/\b(\p{L}+)(\s+)(\1)\b/giu)) {
    if (DOUBLE_OK.has(m[1]!.toLowerCase())) continue;
    const start = m.index + m[1]!.length;
    add({
      rule: "repeated-word",
      category: "grammar",
      start,
      end: start + m[2]!.length + m[3]!.length,
      original: m[2]! + m[3]!,
      replacement: "",
      reason: `« ${m[1]} » répété`,
      objective: true,
    });
  }

  for (const [wrong, right] of Object.entries(TYPOS[language]))
    for (const m of text.matchAll(new RegExp(`(?<![\\p{L}])${escape(wrong)}(?![\\p{L}])`, "giu")))
      add({
        rule: "typo",
        category: "spelling",
        start: m.index,
        end: m.index + m[0].length,
        original: m[0],
        replacement: keepCase(m[0], right),
        reason: "Faute de frappe courante",
        objective: true,
      });

  for (const m of text.matchAll(/([.!?])(\s+)(\p{Ll})/gu)) {
    if (m[1] === "." && ABBREVIATIONS.test(text.slice(0, m.index + 1))) continue;
    const at = m.index + 1 + m[2]!.length;
    add({
      rule: "capital",
      category: "grammar",
      start: at,
      end: at + 1,
      original: m[3]!,
      replacement: m[3]!.toUpperCase(),
      reason: "Majuscule en début de phrase",
      objective: false,
    });
  }

  // Le même mot plein deux fois à moins de douze mots d'écart : seul Alex sait s'il faut le changer.
  const words = [...text.matchAll(/[\p{L}][\p{L}'’-]*/gu)];
  for (let i = 0; i < words.length; i++) {
    const w = words[i]![0].toLowerCase();
    if (w.length < 5 || SHORT.has(w)) continue;
    for (let j = Math.max(0, i - 12); j < i; j++) {
      if (words[j]![0].toLowerCase() !== w) continue;
      add({
        rule: "repetition",
        category: "style",
        start: words[i]!.index,
        end: words[i]!.index + words[i]![0].length,
        original: words[i]![0],
        replacement: null,
        reason: `« ${words[i]![0]} » est déjà employé juste avant : un synonyme ?`,
        objective: false,
      });
      break;
    }
  }

  for (const m of text.matchAll(/[^.!?\n]+[.!?]?/gu)) {
    const count = (m[0].match(/[\p{L}\p{N}]+/gu) ?? []).length;
    if (count <= LONG_SENTENCE) continue;
    const lead = m[0].length - m[0].trimStart().length;
    add({
      rule: "long-sentence",
      category: "clarity",
      start: m.index + lead,
      end: m.index + m[0].trimEnd().length,
      original: m[0].trim(),
      replacement: null,
      reason: `Phrase de ${count} mots : la couper la rendrait plus claire`,
      objective: false,
    });
  }

  for (const [re, replacement, why] of WORDY[language])
    for (const m of text.matchAll(re))
      add({
        rule: "wordy",
        category: "optional",
        start: m.index,
        end: m.index + m[0].length,
        original: m[0],
        replacement: keepCase(m[0], replacement),
        reason: why,
        objective: false,
      });

  if (language === "fr")
    for (const d of weekdayMismatches(text, today)) {
      const at = text.indexOf(d.written);
      if (at < 0) continue;
      add({
        rule: "weekday",
        category: "clarity",
        start: at,
        end: at + d.written.length,
        original: d.written,
        replacement: null,
        reason: `Le ${d.date} est un ${d.actual} : vérifie le jour ou la date`,
        objective: false,
      });
    }

  const spans = protectedSpans(text);
  const kept = out
    .filter((d) => d.rule === "weekday" || d.rule === "long-sentence" || !overlaps(d, spans))
    .sort((a, b) => a.start - b.start || b.end - a.end);
  // Deux suggestions sur le même passage se gêneraient à l'acceptation : la première (la plus large) l'emporte,
  // sauf les signalements sans remplacement, qui ne modifient rien.
  const result: Suggestion[] = [];
  let reach = -1;
  for (const d of kept) {
    if (d.replacement !== null && d.start < reach) continue;
    result.push({ ...d, id: `${d.rule}:${d.start}:${d.original}` });
    if (d.replacement !== null) reach = d.end;
  }
  return result;
}

/** Le repère d'une suggestion ignorée : son passage et ce qui l'entoure, pas sa position, qui bouge à la frappe. */
export function ignoreKey(text: string, s: Pick<Suggestion, "rule" | "start" | "end" | "original">): string {
  const before =
    text
      .slice(Math.max(0, s.start - 40), s.start)
      .match(/[\p{L}\p{N}'’-]+\P{L}*$/u)?.[0]
      .trim() ?? "";
  const after =
    text
      .slice(s.end, s.end + 40)
      .match(/^\P{L}*[\p{L}\p{N}'’-]+/u)?.[0]
      .trim() ?? "";
  return `${s.rule}|${s.original}|${before}|${after}`;
}

/** Applique une suggestion ; rien si le passage a changé depuis le calcul (suggestion périmée). */
export function applySuggestion(text: string, s: Suggestion): string {
  if (s.replacement === null || text.slice(s.start, s.end) !== s.original) return text;
  return text.slice(0, s.start) + s.replacement + text.slice(s.end);
}

/** Applique plusieurs suggestions d'un coup (de la fin vers le début, pour que les positions restent justes). */
export function applyAll(text: string, list: readonly Suggestion[]): string {
  let next = text;
  for (const s of [...list].sort((a, b) => b.start - a.start)) next = applySuggestion(next, s);
  return next;
}
