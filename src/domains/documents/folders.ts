/**
 * Sous-dossier d'un document (29/12/2026). Pur : l'écran et le prompt de lecture s'en servent aussi.
 * Un document se range par projet (la casquette), puis par sous-dossier : un nom court, pas un chemin.
 */
export const MAX_FOLDER_CHARS = 60;

/** Un sous-dossier : espaces resserrés, barres retirées (ce n'est pas un chemin), 60 caractères ; rien → null. */
export function normalizeFolder(value: string | null | undefined): string | null {
  const clean = (value ?? "")
    .replace(/[\\/]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_FOLDER_CHARS)
    .trim();
  return clean || null;
}

/** Deux noms qui ne diffèrent que par la casse ou les accents désignent le même dossier. */
export function folderKey(name: string): string {
  return name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/** Le dossier existant qui porte ce nom (à la casse et aux accents près), sinon le nom tel quel. */
export function matchFolder(name: string | null, existing: readonly string[]): string | null {
  if (!name) return null;
  const key = folderKey(name);
  return existing.find((f) => folderKey(f) === key) ?? name;
}
