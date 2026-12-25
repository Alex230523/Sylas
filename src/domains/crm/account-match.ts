/**
 * Rapprocher une opération de Finances d'une personne (V7, C4, étape 14C), sans base. Un IBAN entier dans le libellé est un
 * fait ; un nom n'est qu'un indice, toujours à vérifier. Rien n'est relié sans qu'Alex le demande.
 */
export type OperationText = { payee: string | null; importedPayee: string | null; notes: string | null };

const folded = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toUpperCase();

/** Les mots d'un nom, sans accents ni initiales, dans n'importe quel ordre (« DUPONT CAMILLE »). */
export const nameWords = (name: string) => [
  ...new Set(
    folded(name)
      .split(/[^A-Z0-9]+/)
      .filter((w) => w.length >= 3),
  ),
];

export function hasIban(text: OperationText, iban: string): boolean {
  // Champ par champ : deux champs collés pourraient former un IBAN qui n'existe nulle part.
  return [text.payee, text.importedPayee, text.notes].some(
    (t) =>
      t &&
      folded(t)
        .replace(/[^A-Z0-9]/g, "")
        .includes(iban),
  );
}

/** Deux mots au moins, tous présents : un prénom seul ne désigne personne. Les notes, écrites à la main, ne comptent pas. */
export function hasName(text: OperationText, name: string): boolean {
  const words = nameWords(name);
  if (words.length < 2) return false;
  return [text.payee, text.importedPayee].some((t) => {
    if (!t) return false;
    const found = new Set(nameWords(t));
    return words.every((w) => found.has(w));
  });
}
