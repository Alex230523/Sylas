import type { Language } from "./language";

/**
 * Traduire un texte sans perdre ses faits (V7 MSG9, étape 17D). Pur.
 *
 * Le moteur traduit bien des phrases, mais il écrit « 1,250,50 € » pour « €1,250.50 », et rien ne lui interdit de perdre une
 * heure ou un lien. Ici : la mise en lignes est gardée, un lien seul sur sa ligne ne passe pas au moteur, les montants
 * reprennent l'écriture de la langue d'arrivée, et tout chiffre, lien ou nom de l'original absent de la traduction est dit.
 */
export const TRANSLATE_MAX = 8_000;
/** Les sens du traducteur local ; `deploy/traduction/modeles.mjs` a les mêmes (vérifié par les tests). */
export const TRANSLATION_PAIRS = ["nl-fr", "en-fr", "de-fr", "fr-nl", "fr-en", "fr-de"] as const;

/** Au plus par demande au traducteur, qui en accepte 400. */
const PARTS_MAX = 200;

export type Missing = { kind: "nombre" | "lien" | "nom"; value: string };
export type Translated = { text: string; missing: Missing[] };

export const URLS = /https?:\/\/[^\s<>"]+/g;
const urlsOf = (text: string): string[] => text.match(URLS) ?? [];
/** Une ligne à traduire a au moins deux lettres à la suite, hors liens et adresses. */
const worthIt = (line: string) => /\p{L}{2}/u.test(line.replace(URLS, " ").replace(/\S+@\S+/g, " "));

/** Les lignes à donner au moteur, et de quoi remettre le texte en place. */
export function splitText(text: string): { parts: string[]; join: (translated: readonly string[]) => string } {
  const lines = text.split("\n");
  const parts = lines.filter(worthIt).map((l) => l.trim());
  return {
    parts,
    join: (translated) => {
      let i = 0;
      return lines.map((l) => (worthIt(l) ? /^\s*/.exec(l)![0] + translated[i++]!.trim() : l)).join("\n");
    },
  };
}

const NUMBER = /\d+(?:[.,\u0020\u00a0\u202f]\d{3})*(?:[.,]\d{1,2})?(?!\d)/g;
const digits = (value: string) => value.replace(/\D/g, "");
const withoutUrls = (text: string) => text.replace(URLS, " ");
const numbersOf = (text: string) => withoutUrls(text).match(NUMBER) ?? [];

/** Comment chaque langue écrit un montant : ses milliers, puis ses décimales. */
const AMOUNT: Record<Language, { group: string; read: RegExp; decimal: string }> = {
  fr: { group: "\u00a0", read: /^\d{1,3}(?:[\u0020\u00a0\u202f.]\d{3})+(?:,\d{1,2})?$/, decimal: "," },
  nl: { group: ".", read: /^\d{1,3}(?:[.\u0020\u00a0\u202f]\d{3})+(?:,\d{1,2})?$/, decimal: "," },
  de: { group: ".", read: /^\d{1,3}(?:[.\u0020\u00a0\u202f]\d{3})+(?:,\d{1,2})?$/, decimal: "," },
  en: { group: ",", read: /^\d{1,3}(?:[,\u0020\u00a0\u202f]\d{3})+(?:\.\d{1,2})?$/, decimal: "." },
};

/** Un montant à milliers (« 1,250.50 ») réécrit pour la langue d'arrivée ; ambigu, il est laissé tel quel. */
function rewriteAmount(value: string, from: Language, to: Language): string | null {
  if (!AMOUNT[from].read.test(value)) return null;
  const cents = new RegExp(`\\${AMOUNT[from].decimal}(\\d{1,2})$`).exec(value)?.[1];
  const whole = digits(cents ? value.slice(0, -cents.length - 1) : value);
  return whole.replace(/\B(?=(\d{3})+$)/g, AMOUNT[to].group) + (cents ? AMOUNT[to].decimal + cents : "");
}

function fixAmounts(original: string, translated: string, from: Language, to: Language): string {
  let out = translated;
  for (const value of new Set(numbersOf(original))) {
    const wanted = rewriteAmount(value, from, to);
    if (!wanted) continue;
    // « 1,250,50 » : le moteur a gardé les chiffres, pas l'écriture. Mêmes chiffres dans le même ordre, donc même montant.
    const loose = new RegExp(`(?<![\\d.,])${digits(value).split("").join("[.,\\u0020\\u00a0\\u202f]?")}(?!\\d)`, "g");
    out = out.replace(loose, wanted);
  }
  return out;
}

/** Chaque nombre d'un texte et ses écritures justes : « 3 pm » est aussi 15, « 09 h » est aussi 9. */
function numberForms(text: string): { value: string; forms: string[] }[] {
  const plain = withoutUrls(text);
  return [...plain.matchAll(NUMBER)].map((m) => {
    const value = digits(m[0]).replace(/^0+(?=\d)/, "");
    const afternoon = Number(value) < 12 && /^(?::\d{2})?\s?p\.?m\b/i.test(plain.slice(m.index + m[0].length));
    return { value: m[0], forms: afternoon ? [value, String(Number(value) + 12)] : [value] };
  });
}

/** Des mots qui prennent une majuscule sans être un nom, et qui se traduisent. */
const NOT_NAMES = new Set(
  `Monday Tuesday Wednesday Thursday Friday Saturday Sunday January February March April May June July August September October November
   December English French Dutch German Belgian Flemish Christmas Easter Français Néerlandais Anglais Allemand Noël Pâques Sir Madam`.split(
    /\s+/,
  ),
);
/** Les noms au milieu d'une phrase. L'allemand met une majuscule à tous ses noms communs : rien à en tirer. */
function namesOf(text: string, language: Language): string[] {
  if (language === "de") return [];
  return [...new Set([...withoutUrls(text).matchAll(/(?<=[\p{Ll}\d,] )\p{Lu}\p{Ll}{2,}/gu)].map((m) => m[0]))].filter(
    (n) => !NOT_NAMES.has(n),
  );
}

export function missingFrom(original: string, translated: string, from: Language): Missing[] {
  const missing: Missing[] = [];
  const kept = urlsOf(translated);
  for (const url of new Set(urlsOf(original))) if (!kept.includes(url)) missing.push({ kind: "lien", value: url });
  const left = numberForms(translated).map((n) => n.forms);
  for (const number of numberForms(original)) {
    const at = left.findIndex((forms) => forms.some((f) => number.forms.includes(f)));
    if (at < 0) missing.push({ kind: "nombre", value: number.value });
    else left.splice(at, 1);
  }
  const lower = translated.toLocaleLowerCase("fr");
  for (const name of namesOf(original, from)) if (!lower.includes(name.toLocaleLowerCase("fr"))) missing.push({ kind: "nom", value: name });
  return missing.slice(0, 8);
}

/** Traduit plusieurs textes en une seule demande au moteur, chacun remis dans sa forme et vérifié. */
export async function translateAll(
  translate: (texts: string[]) => Promise<string[]>,
  texts: readonly string[],
  from: Language,
  to: Language,
): Promise<Translated[]> {
  const split = texts.map(splitText);
  const parts = split.flatMap((s) => s.parts);
  const done: string[] = [];
  for (let i = 0; i < parts.length; i += PARTS_MAX) done.push(...(await translate(parts.slice(i, i + PARTS_MAX))));
  let at = 0;
  return texts.map((original, i) => {
    const mine = done.slice(at, (at += split[i]!.parts.length));
    const text = fixAmounts(original, split[i]!.join(mine), from, to);
    return { text, missing: missingFrom(original, text, from) };
  });
}
