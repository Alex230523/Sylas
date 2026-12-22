import { matchName } from "./format";

/**
 * Communication V7, étape 08B (C8) : lire la fonction et l'employeur dans la signature d'un mail que la personne a
 * elle-même écrit. Règles pures, volontairement prudentes : on préfère ne rien lire que lire de travers.
 *
 * - Seul le texte propre du mail compte : la citation d'un échange précédent (« > », « Le … a écrit : »,
 *   « -----Original Message----- », bloc « De : … ») est coupée, pour ne pas prêter à la personne la signature
 *   d'une autre.
 * - La signature doit porter le nom complet de la personne sur une ligne à lui seul : c'est ce qui rend la
 *   valeur attribuable. Un prénom seul ne suffit pas.
 * - La ligne qui suit le nom donne la fonction (et l'employeur s'il est séparé par « | », « – », « — », « chez »,
 *   « at » ou « @ ») ; sinon la ligne d'après donne l'employeur. Un numéro, une adresse ou un lien n'est jamais
 *   pris pour une fonction.
 */

export type SignatureReading = { jobTitle: string | null; organization: string | null };

const QUOTE_START = [
  /^>/,
  /^(le|on) .{3,200}(a écrit|wrote)\s*:?\s*$/i,
  /^-{2,}\s*(original message|message d'origine|forwarded message|message transféré)/i,
  /^(de|from)\s*:\s*\S/i,
  /^_{8,}$/,
];

/** Le texte écrit par l'expéditeur, sans ce qu'il cite. */
export function ownText(body: string): string {
  const lines = body.replace(/\r\n?/g, "\n").split("\n");
  const out: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (QUOTE_START.some((re) => re.test(trimmed))) break;
    out.push(line);
  }
  return out.join("\n");
}

const CONTACT_LIKE = /@|https?:|www\.|\d{4,}|\+\d|\(\d|tél|tel\.|phone|mobile|gsm|fax/i;
const SEPARATOR = /\s*(?:\||–|—|\s-\s|\bchez\b|\bat\b|\s@\s)\s*/i;

function clean(value: string): string | null {
  const v = value.replace(/\s+/g, " ").replace(/^[\s,;·•*_-]+|[\s,;·•*_-]+$/g, "");
  if (v.length < 2 || v.length > 80) return null;
  if (CONTACT_LIKE.test(v)) return null;
  // Une phrase n'est pas une fonction : trop de mots, ou une ponctuation de fin.
  if (v.split(" ").length > 8 || /[.!?]$/.test(v)) return null;
  return v;
}

/**
 * La fonction et l'employeur lus dans la signature, ou null si rien n'est attribuable avec assurance.
 * `fullName` : prénom et nom tels que la fiche les connaît.
 */
export function readSignature(body: string, fullName: { givenName: string | null; familyName: string | null }): SignatureReading | null {
  if (!fullName.givenName?.trim() || !fullName.familyName?.trim()) return null;
  const wanted = matchName(`${fullName.givenName} ${fullName.familyName}`);
  const reversed = matchName(`${fullName.familyName} ${fullName.givenName}`);
  const lines = ownText(body)
    .split("\n")
    .map((l) => l.trim());
  // Une signature est en bas : on ne regarde que les quinze dernières lignes écrites.
  let end = lines.length;
  while (end > 0 && !lines[end - 1]) end -= 1;
  const tail = lines.slice(Math.max(0, end - 15), end);
  const at = tail.findIndex((l) => {
    const n = matchName(l.replace(/^[-–—\s]+/, ""));
    return n === wanted || n === reversed;
  });
  if (at < 0) return null;
  const next = tail.slice(at + 1).filter(Boolean);
  const first = next[0];
  if (!first) return null;
  const parts = first.split(SEPARATOR).filter(Boolean);
  if (parts.length >= 2) {
    const jobTitle = clean(parts[0]!);
    const organization = clean(parts.slice(1).join(" "));
    return jobTitle || organization ? { jobTitle, organization } : null;
  }
  const jobTitle = clean(first);
  if (!jobTitle) return null;
  const second = next[1] ? clean(next[1]) : null;
  return { jobTitle, organization: second };
}

/** Deux valeurs désignent-elles la même chose (casse, accents et espaces mis à part) ? */
export function sameValue(a: string | null | undefined, b: string | null | undefined): boolean {
  return matchName(a ?? "") === matchName(b ?? "");
}
