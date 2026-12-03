import { z } from "zod";

/**
 * Schéma de modification (PATCH) tiré d'un schéma de création.
 *
 * Pourquoi pas `schema.partial()` : avec Zod 4, un champ `.default(x)` reste
 * rempli par sa valeur par défaut quand il est absent, même après `partial()`.
 * Un PATCH `{ notes }` sur un espace remettait donc son état à « idée », sa
 * priorité à « moyenne » et vidait ses zones. Ici, chaque valeur par défaut est
 * retirée : un champ absent reste absent, et la fonction de modification garde
 * la valeur enregistrée. Un PATCH vide est refusé (« rien à modifier »).
 */
type WithoutDefault<S> = S extends z.ZodDefault<infer Inner> ? Inner : S;
type PatchShape<T extends z.ZodRawShape> = { [K in keyof T]: z.ZodOptional<WithoutDefault<T[K]>> };

export function patchOf<T extends z.ZodRawShape>(schema: z.ZodObject<T>) {
  const shape = Object.fromEntries(
    Object.entries(schema.shape).map(([key, field]) => [
      key,
      (field instanceof z.ZodDefault ? (field.unwrap() as z.ZodType) : (field as z.ZodType)).optional(),
    ]),
  ) as unknown as PatchShape<T>;
  return z.object(shape).refine((patch) => Object.keys(patch).length > 0, "rien à modifier");
}
