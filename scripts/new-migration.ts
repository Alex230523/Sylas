/**
 * npm run db:new -- sujet_en_minuscules
 *
 * Crée db/migrations/NNNN_sujet.sql avec le numéro suivant. Une migration
 * appliquée ne se modifie jamais : toute correction passe par un nouveau fichier.
 */
import { readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const subject = process.argv[2];
if (!subject || !/^[a-z0-9_]+$/.test(subject)) {
  console.error("Usage : npm run db:new -- sujet_en_minuscules (lettres, chiffres, _)");
  process.exit(1);
}
const directory = fileURLToPath(new URL("../db/migrations/", import.meta.url));
const numbers = (await readdir(directory))
  .map((name) => /^(\d{4})_/.exec(name)?.[1])
  .filter((n): n is string => n !== undefined)
  .map(Number);
const next = String((numbers.length ? Math.max(...numbers) : 0) + 1).padStart(4, "0");
const file = `${next}_${subject}.sql`;
await writeFile(
  path.join(directory, file),
  `-- ${file}\n-- Pourquoi cette migration : …\n-- Rappel : ne plus jamais modifier ce fichier une fois appliqué.\n\n`,
  { flag: "wx" },
);
console.log(`Créée : db/migrations/${file}`);
