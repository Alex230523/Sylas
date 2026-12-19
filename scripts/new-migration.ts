/**
 * npm run db:new -- sujet_en_minuscules
 *
 * Crée db/migrations/AAAAMMJJHHMM_sujet.sql, préfixé de l'heure UTC (docs/decisions/0058) :
 * deux agents qui créent une migration au même moment sur deux branches ne prennent pas le même
 * nom, sans avoir à se réserver un numéro. Une migration appliquée ne se modifie jamais : toute
 * correction passe par un nouveau fichier.
 */
import { readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkMigrationNames, utcStamp } from "../src/lib/db/migrations";

const subject = process.argv[2];
if (!subject || !/^[a-z0-9_]+$/.test(subject)) {
  console.error("Usage : npm run db:new -- sujet_en_minuscules (lettres, chiffres, _)");
  process.exit(1);
}
const directory = fileURLToPath(new URL("../db/migrations/", import.meta.url));
const existing = (await readdir(directory)).filter((n) => n.endsWith(".sql"));
const file = `${utcStamp(new Date())}_${subject}.sql`;
// Même minute qu'une autre migration de ce dépôt : le migrateur la refuserait, autant le dire tout de suite.
checkMigrationNames([...existing, file]);
await writeFile(
  path.join(directory, file),
  `-- ${file}\n-- Pourquoi cette migration : …\n-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).\n\n`,
  { flag: "wx" },
);
console.log(`Créée : db/migrations/${file}`);
