/**
 * npm run db:check [-- origin/main]
 *
 * Compare les migrations de la branche à celles de sa base (par défaut origin/main) : aucune
 * migration publiée modifiée, renommée ou supprimée ; les nouvelles au format horodaté, plus
 * récentes que la dernière de la base ; aucun nom en double. Lancé par la CI sur chaque pull
 * request, et à lancer avant d'en ouvrir une. Ne touche à aucune base.
 */
import { execFileSync } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { compareWithBase } from "../src/lib/db/migrations";

const base = process.argv[2] ?? "origin/main";
const directory = fileURLToPath(new URL("../db/migrations/", import.meta.url));
const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

const baseFiles = new Map<string, string>();
for (const name of git("ls-tree", "--name-only", `${base}:db/migrations`)
  .split("\n")
  .filter((n) => n.endsWith(".sql"))) {
  baseFiles.set(name, git("show", `${base}:db/migrations/${name}`));
}
const headFiles = new Map<string, string>();
for (const name of (await readdir(directory)).filter((n) => n.endsWith(".sql"))) {
  headFiles.set(name, await readFile(path.join(directory, name), "utf8"));
}
const problems = compareWithBase(baseFiles, headFiles);
if (problems.length) {
  for (const p of problems) console.error(`✗ ${p}`);
  process.exit(1);
}
const added = [...headFiles.keys()].filter((n) => !baseFiles.has(n));
console.log(
  `Migrations conformes à ${base} (${headFiles.size} fichiers, ${added.length} nouveau${added.length > 1 ? "x" : ""}${added.length ? ` : ${added.join(", ")}` : ""}).`,
);
