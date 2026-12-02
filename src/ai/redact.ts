/**
 * Masquage des données que Claude ne doit JAMAIS recevoir (plan directeur,
 * Sécurité › IA) : IBAN, numéros de carte bancaire, numéro de registre national
 * belge, numéro de carte d'identité belge, numéro de passeport.
 *
 * Fichier pur : appliqué par la passerelle (gateway.ts) à TOUT texte envoyé à
 * Claude, en plus des modules qui l'appellent sur leurs données. Chaque motif
 * est vérifié par sa somme de contrôle (modulo 97, Luhn) pour ne pas masquer
 * un simple numéro de commande ou de suivi de colis.
 */
export type RedactionCounts = { iban: number; card: number; nationalNumber: number; idCard: number; passport: number };

export const PLACEHOLDERS = {
  iban: "[IBAN masqué]",
  card: "[carte bancaire masquée]",
  nationalNumber: "[numéro national masqué]",
  idCard: "[carte d'identité masquée]",
  passport: "[passeport masqué]",
} as const;

// Longueur exacte de l'IBAN des pays les plus courants (sinon : 15 à 34 caractères).
const IBAN_LENGTHS: Record<string, number> = {
  BE: 16,
  NL: 18,
  LU: 20,
  FR: 27,
  DE: 22,
  GB: 22,
  IE: 22,
  ES: 24,
  IT: 27,
  PT: 25,
  CH: 21,
  AT: 20,
  MC: 27,
};

/** Reste modulo 97 d'un nombre écrit en chiffres (sans dépasser la précision des nombres). */
function mod97(digits: string): number {
  let remainder = 0;
  for (let i = 0; i < digits.length; i += 7) remainder = Number(`${remainder}${digits.slice(i, i + 7)}`) % 97;
  return remainder;
}

export function isValidIban(compact: string): boolean {
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(compact)) return false;
  const expected = IBAN_LENGTHS[compact.slice(0, 2)];
  if (expected !== undefined && compact.length !== expected) return false;
  const rearranged = compact.slice(4) + compact.slice(0, 4);
  const numeric = rearranged.replace(/[A-Z]/g, (letter) => String(letter.charCodeAt(0) - 55));
  return mod97(numeric) === 1;
}

export function luhnValid(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

/** Préfixes des réseaux de cartes (Visa, Mastercard, Amex, Bancontact, Maestro, Discover, Diners, JCB). */
function looksLikeCardNetwork(digits: string): boolean {
  const two = Number(digits.slice(0, 2));
  const four = Number(digits.slice(0, 4));
  return (
    digits.startsWith("4") ||
    (two >= 51 && two <= 55) ||
    (four >= 2221 && four <= 2720) ||
    two === 34 ||
    two === 37 ||
    two === 35 ||
    two === 36 ||
    two === 38 ||
    digits.startsWith("6011") ||
    two === 65 ||
    two === 50 ||
    (two >= 56 && two <= 69)
  );
}

/** Numéro de registre national belge (AA.MM.JJ-XXX.CC) : date plausible et clé modulo 97. */
export function isValidBelgianNationalNumber(digits: string): boolean {
  if (!/^\d{11}$/.test(digits)) return false;
  const month = Number(digits.slice(2, 4)) % 20; // +20 ou +40 pour les numéros bis
  const day = Number(digits.slice(4, 6));
  if (month > 12 || day > 31) return false;
  const base = digits.slice(0, 9);
  const check = Number(digits.slice(9));
  return 97 - mod97(base) === check || 97 - mod97(`2${base}`) === check;
}

/** Numéro de carte d'identité belge (XXX-XXXXXXX-YY) : YY = 10 premiers chiffres modulo 97 (97 si 0). */
export function isValidBelgianIdCard(digits: string): boolean {
  if (!/^\d{12}$/.test(digits)) return false;
  const remainder = mod97(digits.slice(0, 10));
  return (remainder === 0 ? 97 : remainder) === Number(digits.slice(10));
}

const IBAN_CANDIDATE = /\b[A-Z]{2}\d{2}(?:[ \u00a0]?[A-Z0-9]{4}){2,7}(?:[ \u00a0]?[A-Z0-9]{1,3})?\b/g;
const CARD_CANDIDATE = /\b(?:\d{4}([ -]?)\d{4}\1\d{4}\1\d{1,7}|\d{4}([ -]?)\d{6}\2\d{5})\b/g;
const NATIONAL_CANDIDATE = /\b\d{2}[. ]?\d{2}[. ]?\d{2}[-. ]?\d{3}[. ]?\d{2}\b/g;
const ID_CARD_CANDIDATE = /\b\d{3}-\d{7}-\d{2}\b/g;
const PASSPORT_CANDIDATE = /\b(passeport|passport|paspoort)((?:\s*(?:n°|nº|no\.?|nr\.?|numéro|number|nummer|:))*\s*)([A-Z]{2}\d{6,7})\b/gi;

export function redactSensitive(text: string): { text: string; counts: RedactionCounts } {
  const counts: RedactionCounts = { iban: 0, card: 0, nationalNumber: 0, idCard: 0, passport: 0 };
  let result = text.replace(IBAN_CANDIDATE, (match) => {
    // Le motif peut avaler le mot suivant : on cherche la plus longue partie valide en tête.
    const chars = [...match];
    const alnumPositions = chars.flatMap((c, i) => (/[A-Z0-9]/.test(c) ? [i] : []));
    const compact = alnumPositions.map((i) => chars[i]).join("");
    for (let length = Math.min(compact.length, 34); length >= 15; length--) {
      if (isValidIban(compact.slice(0, length))) {
        counts.iban++;
        return PLACEHOLDERS.iban + match.slice(alnumPositions[length - 1]! + 1);
      }
    }
    return match;
  });
  result = result.replace(CARD_CANDIDATE, (match) => {
    const digits = match.replace(/\D/g, "");
    if (digits.length < 13 || digits.length > 19 || !looksLikeCardNetwork(digits) || !luhnValid(digits)) return match;
    counts.card++;
    return PLACEHOLDERS.card;
  });
  result = result.replace(ID_CARD_CANDIDATE, (match) => {
    if (!isValidBelgianIdCard(match.replace(/\D/g, ""))) return match;
    counts.idCard++;
    return PLACEHOLDERS.idCard;
  });
  result = result.replace(NATIONAL_CANDIDATE, (match) => {
    if (!isValidBelgianNationalNumber(match.replace(/\D/g, ""))) return match;
    counts.nationalNumber++;
    return PLACEHOLDERS.nationalNumber;
  });
  result = result.replace(PASSPORT_CANDIDATE, (_match, word: string, separator: string) => {
    counts.passport++;
    return `${word}${separator}${PLACEHOLDERS.passport}`;
  });
  return { text: result, counts };
}

export function totalRedactions(counts: RedactionCounts): number {
  return counts.iban + counts.card + counts.nationalNumber + counts.idCard + counts.passport;
}
