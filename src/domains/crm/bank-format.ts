/** Coordonnées bancaires (V7, C4, étape 14A), sans base : contrôle, masque et QR de virement calculé sur place. */

/** Pays de l'espace SEPA et longueur de leur IBAN : le QR de virement n'existe que pour eux. */
const SEPA: Record<string, number> = {
  AD: 24, AT: 20, BE: 16, BG: 22, CH: 21, CY: 28, CZ: 24, DE: 22, DK: 18, EE: 20, ES: 24, FI: 18, FR: 27, GB: 22, GI: 23, GR: 27, HR: 21,
  HU: 28, IE: 22, IS: 26, IT: 27, LI: 21, LT: 20, LU: 20, LV: 21, MC: 27, MT: 31, NL: 18, NO: 15, PL: 28, PT: 25, RO: 24, SE: 24, SI: 19,
  SK: 24, SM: 27, VA: 22,
}; // prettier-ignore

export const normalizeIban = (value: string) => value.replace(/[\s.-]/g, "").toUpperCase();

/** Forme, longueur du pays quand elle est connue, puis clé de contrôle (modulo 97). */
export function isValidIban(value: string): boolean {
  const iban = normalizeIban(value);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return false;
  const length = SEPA[iban.slice(0, 2)];
  if (length && iban.length !== length) return false;
  let rest = 0;
  for (const char of iban.slice(4) + iban.slice(0, 4))
    for (const digit of /\d/.test(char) ? char : String(char.charCodeAt(0) - 55)) rest = (rest * 10 + Number(digit)) % 97;
  return rest === 1;
}

export const isValidBic = (value: string) => /^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(value);
export const formatIban = (iban: string) => iban.replace(/(.{4})(?=.)/g, "$1 ");
export const maskIban = (iban: string) => `•••• ${iban.slice(-4)}`;

export type BankDetails = { holder: string; bank: string | null; iban: string; bic: string | null; currency: string };

/** Pourquoi aucun QR n'est proposé, ou null s'il est possible. */
export function qrUnavailable(bank: Pick<BankDetails, "iban" | "currency">): string | null {
  if (bank.currency !== "EUR") return "Pas de QR : ce format n'existe que pour des euros.";
  return SEPA[bank.iban.slice(0, 2)] ? null : "Pas de QR : ce compte est hors de l'espace SEPA.";
}

/** Texte du QR de virement européen (EPC069-12, version 2). Montant en centimes, facultatif. */
export function transferQrText(bank: BankDetails, payment: { cents: number | null; message: string }): string {
  const line = (text: string, max: number) => text.replace(/\s+/g, " ").trim().slice(0, max);
  return [
    "BCD",
    "002",
    "1",
    "SCT",
    bank.bic ?? "",
    line(bank.holder, 70),
    bank.iban,
    payment.cents ? `EUR${(payment.cents / 100).toFixed(2)}` : "",
    "",
    "",
    line(payment.message, 140),
  ]
    .join("\n")
    .trimEnd();
}
