/**
 * Prend les modèles une fois chez Mozilla et vérifie leur empreinte, à chaque démarrage. Ce conteneur a Internet ; il ne
 * voit jamais un message.
 */
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { MODELES, nomDe, SOURCE } from "./modeles.mjs";

const racine = process.env.TRADUCTION_MODELES ?? "/modeles";
const empreinte = (octets) => createHash("sha256").update(octets).digest("hex");

async function prendre(url) {
  for (let essai = 1; ; essai++) {
    try {
      const reponse = await fetch(url, { signal: AbortSignal.timeout(300_000) });
      if (!reponse.ok) throw new Error(`HTTP ${reponse.status}`);
      return gunzipSync(Buffer.from(await reponse.arrayBuffer()), { maxOutputLength: 128 * 1024 * 1024 });
    } catch (erreur) {
      if (essai === 4) throw erreur;
      await new Promise((r) => setTimeout(r, essai * 5_000));
    }
  }
}

for (const [paire, modele] of Object.entries(MODELES)) {
  const dossier = join(racine, paire);
  await mkdir(dossier, { recursive: true });
  for (const genre of ["model", "lex", "vocab"]) {
    const nom = nomDe[genre](paire);
    const fichier = join(dossier, nom);
    if (existsSync(fichier) && empreinte(await readFile(fichier)) === modele[genre]) continue;
    console.log(`${nom} : téléchargement…`);
    const octets = await prendre(`${SOURCE}/${modele.dossier}/exported/${nom}.gz`);
    if (empreinte(octets) !== modele[genre]) {
      await rm(fichier, { force: true });
      console.error(`${nom} : l'empreinte ne correspond pas, fichier refusé.`);
      process.exit(1);
    }
    await writeFile(`${fichier}.partiel`, octets, { mode: 0o644 });
    await rename(`${fichier}.partiel`, fichier);
  }
}
console.log("Modèles de traduction : prêts.");
