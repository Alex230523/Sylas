/**
 * Langue d'une rédaction (Communication V7, M10) — fichier pur.
 *
 * Français, anglais et néerlandais seulement : ce sont les trois langues que SYLAS corrige. On compte les mots
 * outils les plus fréquents de chaque langue ; sans indice net (texte trop court, mots communs aux trois), on garde
 * le français, la langue d'Alex. Alex peut toujours choisir lui-même la langue d'une rédaction.
 */
export const LANGUAGES = ["fr", "en", "nl"] as const;
export type Language = (typeof LANGUAGES)[number];

export const LANGUAGE_LABEL: Record<Language, string> = { fr: "Français", en: "English", nl: "Nederlands" };

const STOPWORDS: Record<Language, ReadonlySet<string>> = {
  fr: new Set(
    "le la les un une des du de et est sont je tu il elle nous vous ils elles ce cette ces que qui pour pas ne avec sur dans au aux mais ou donc merci bonjour bien très mon ma mes ton ta tes votre vos notre nos".split(
      " ",
    ),
  ),
  en: new Set(
    "the a an and is are i you he she we they it this that these those to of in on for with not but or so thanks thank hello hi my your our their be have has will would can".split(
      " ",
    ),
  ),
  nl: new Set(
    "de het een en is zijn ik jij je hij zij wij jullie ze dit dat deze die voor van met niet maar of dus bedankt dank hallo hoi mijn jouw uw onze hun heb heeft wordt kan zal ook naar bij".split(
      " ",
    ),
  ),
};

/** Les mots d'un texte, en minuscules (lettres, apostrophes et traits d'union). */
export const wordsOf = (text: string) => text.toLowerCase().match(/[\p{L}][\p{L}'’-]*/gu) ?? [];

/** La langue la plus probable d'un texte ; `null` si le texte ne donne aucun indice. */
export function detectLanguage(text: string): Language | null {
  const words = wordsOf(text);
  if (words.length === 0) return null;
  const score: Record<Language, number> = { fr: 0, en: 0, nl: 0 };
  for (const w of words) for (const l of LANGUAGES) if (STOPWORDS[l].has(w)) score[l] += 1;
  // Les accents et les digrammes trahissent une langue même dans un texte court.
  if (/[éèêàùçœ]/i.test(text)) score.fr += 2;
  if (/\b\w*(ij|oe|ui)\w*\b/i.test(text) && !/[éèêàç]/i.test(text)) score.nl += 1;
  const ranked = [...LANGUAGES].sort((a, b) => score[b] - score[a]);
  const best = ranked[0]!;
  if (score[best] === 0 || score[best] === score[ranked[1]!]) return null;
  return best;
}

/** Langue à utiliser : le choix d'Alex s'il y en a un, sinon la détection, sinon le français. */
export function resolveLanguage(text: string, manual: Language | null): Language {
  return manual ?? detectLanguage(text) ?? "fr";
}
