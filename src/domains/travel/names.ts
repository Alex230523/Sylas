/**
 * Comparer deux noms de lieux : sans accents, sans majuscules, sans ponctuation. Pur et sans dépendance, pour
 * être lu aussi par le navigateur (les statistiques de la relecture). « L’Île », « L'ile » et « l ile » se
 * valent ; les lettres non latines sont gardées.
 */
export function normName(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}
