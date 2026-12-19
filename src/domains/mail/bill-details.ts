/**
 * Ce qu'une facture reçue par mail dit d'elle-même (plan unique 21) : la
 * communication structurée, le compte du bénéficiaire et le montant à payer,
 * lus dans le texte du mail par des règles, sans IA. Pur.
 *
 * Prudence d'abord : une communication et un IBAN ne sont gardés que si leur
 * clé de contrôle est juste ; un montant seulement quand un seul est annoncé
 * comme « à payer » (ou, à défaut, comme « total » ou « montant »). Dans le
 * doute, rien : la fenêtre dit alors que le mail ne le précise pas, plutôt
 * que d'afficher un chiffre faux.
 */

/** Le texte lu au plus : une facture tient en quelques pages. */
const MAX_TEXT = 50_000;

const mod97 = (digits: string): number => {
  let rest = 0;
  for (const c of digits) rest = (rest * 10 + Number(c)) % 97;
  return rest;
};

/** « +++123/4567/89012+++ » : dix chiffres, puis leur reste modulo 97 (97 quand il est nul). */
export function findStructuredCommunication(text: string | null | undefined): string | null {
  if (!text) return null;
  const pattern = /(?:\+{3}|\*{3})\s*(\d{3})\s*\/\s*(\d{4})\s*\/\s*(\d{5})\s*(?:\+{3}|\*{3})/g;
  for (const match of text.slice(0, MAX_TEXT).matchAll(pattern)) {
    const digits = `${match[1]}${match[2]}${match[3]}`;
    const check = mod97(digits.slice(0, 10)) || 97;
    if (check === Number(digits.slice(10))) return `+++${match[1]}/${match[2]}/${match[3]}+++`;
  }
  return null;
}

/** Les douze chiffres d'une communication, pour la retrouver dans un libellé bancaire. */
export function communicationDigits(communication: string): string {
  return communication.replace(/\D/g, "");
}

/** Un IBAN dont la clé est juste, écrit par groupes de quatre (« BE68 5390 0754 7034 »). */
export function findIban(text: string | null | undefined): string | null {
  if (!text) return null;
  const pattern = /\b([A-Z]{2}\d{2}(?:[ \u00a0]?[A-Z0-9]{4}){2,7}(?:[ \u00a0]?[A-Z0-9]{1,3})?)\b/g;
  for (const match of text.slice(0, MAX_TEXT).matchAll(pattern)) {
    const iban = match[1]!.replace(/[ \u00a0]/g, "");
    // Un IBAN belge fait 16 caractères ; ailleurs, entre 15 et 34.
    if (iban.length < 15 || iban.length > 34 || (iban.startsWith("BE") && iban.length !== 16)) continue;
    const rearranged = `${iban.slice(4)}${iban.slice(0, 4)}`.replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
    if (mod97(rearranged) === 1) return iban.replace(/(.{4})(?=.)/g, "$1 ");
  }
  return null;
}

const NUMBER = String.raw`(\d{1,3}(?:[ .\u00a0\u202f]\d{3})*(?:,\d{2})?|\d+(?:[.,]\d{2})?)`;
const toCents = (raw: string): number | null => {
  const clean = raw.replace(/[ \u00a0\u202f]/g, "");
  // « 1.234,56 » (à la belge) ou « 1234.56 » : la virgule, ou un point suivi de deux chiffres en fin, sépare les centimes.
  const normalized = /,\d{2}$/.test(clean)
    ? clean.replace(/\./g, "").replace(",", ".")
    : /\.\d{2}$/.test(clean)
      ? clean
      : clean.replace(/\./g, "");
  const value = Number(normalized);
  return Number.isFinite(value) && value > 0 && value < 10_000_000 ? Math.round(value * 100) : null;
};

function amountsAfter(text: string, labels: string): number[] {
  const pattern = new RegExp(String.raw`(?:${labels})[^\d€\n]{0,30}(?:(?:€|EUR)\s?${NUMBER}|${NUMBER}\s?(?:€|EUR\b))`, "giu");
  const found: number[] = [];
  for (const match of text.matchAll(pattern)) {
    const cents = toCents(match[1] ?? match[2] ?? "");
    if (cents !== null) found.push(cents);
  }
  return [...new Set(found)];
}

/** Le montant à payer, en centimes, quand le mail l'annonce sans ambiguïté. */
export function findAmountDue(text: string | null | undefined): number | null {
  if (!text) return null;
  const body = text.slice(0, MAX_TEXT);
  for (const labels of [
    String.raw`à payer|a payer|montant dû|montant du|solde dû|net à payer|amount due|te betalen`,
    String.raw`total|montant|amount|bedrag`,
  ]) {
    const amounts = amountsAfter(body, labels);
    if (amounts.length === 1) return amounts[0]!;
    if (amounts.length > 1) return null;
  }
  return null;
}
