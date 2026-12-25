import "server-only";
import { AppError } from "@/lib/errors";
import type { Upload } from "./http";

/** Le fichier de contacts et la façon de le lire, tels que le formulaire les envoie. Le cœur vérifie tout. */
export function importSourceOf({ file, fields }: Upload) {
  if (!file) throw new AppError("INVALID_INPUT", "Choisis un fichier Excel (.xlsx), CSV ou vCard (.vcf).");
  let mapping: unknown;
  try {
    mapping = fields.mapping ? JSON.parse(fields.mapping) : undefined;
  } catch {
    throw new AppError("INVALID_INPUT", "Colonnes illisibles : refais l'aperçu.");
  }
  return { bytes: file.bytes, sheet: fields.sheet ? Number(fields.sheet) : undefined, mapping };
}
